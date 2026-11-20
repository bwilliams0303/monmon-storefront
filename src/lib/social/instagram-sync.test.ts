import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createTestDb, databaseUrl, type TestTx } from "@/lib/catalog/test-db";
import { instagramAuth, socialPosts, type Db } from "@/lib/db";
import { decryptToken } from "./crypto";
import {
  INSTAGRAM_ACCOUNT_ID,
  INSTAGRAM_TOKEN_PLACEHOLDER,
  REFRESH_AFTER_MS,
  isAllowedImageUrl,
  syncInstagram,
  tokenKind,
  type InstagramSyncDeps,
} from "./instagram-sync";

const SECRET = "instagram-test-secret-".padEnd(40, "x");
const SEED = "IGAAseed0123456789";
const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date("2026-11-01T14:00:00Z");

type Item = { id: string; media_type: string; media_url?: string; thumbnail_url?: string };

const item = (id: string, extra: Partial<Item> = {}): Item => ({
  id,
  media_type: "IMAGE",
  media_url: `https://scontent.cdninstagram.com/${id}.jpg`,
  ...extra,
});

/** A fake Instagram + CDN. Tests change `state` between syncs. */
function fakeWorld() {
  const state = {
    media: [] as Item[],
    mediaStatus: 200,
    mediaBody: undefined as unknown,
    refreshStatus: 200,
    refreshedToken: "IGAArefreshed0123456789",
    throwOnFetch: undefined as string | undefined,
  };
  const calls: string[] = [];
  const files = new Map<string, Buffer>();
  const fetchFake = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (state.throwOnFetch) throw new Error(state.throwOnFetch.replace("URL", url));
    const facebookMedia = new RegExp(`^https://graph\\.facebook\\.com/v\\d+\\.\\d+/${INSTAGRAM_ACCOUNT_ID}/media\\?`);
    if (url.startsWith("https://graph.instagram.com/me/media") || facebookMedia.test(url)) {
      if (state.mediaStatus !== 200) {
        return Response.json(state.mediaBody ?? { error: { message: "Bad request", code: 1 } }, {
          status: state.mediaStatus,
        });
      }
      const data = state.media.map((m) => ({
        ...m,
        permalink: `https://www.instagram.com/p/${m.id}/`,
        timestamp: "2026-10-30T12:00:00+0000",
      }));
      return Response.json({ data });
    }
    if (url.startsWith("https://graph.instagram.com/refresh_access_token")) {
      if (state.refreshStatus !== 200) {
        return Response.json({ error: { message: "Cannot refresh", code: 10 } }, { status: state.refreshStatus });
      }
      return Response.json({ access_token: state.refreshedToken, token_type: "bearer", expires_in: 5184000 });
    }
    return new Response(new Uint8Array([1, 2, 3, 4]), { headers: { "content-type": "image/jpeg" } });
  });
  const storage = {
    put: vi.fn(async (key: string, data: Buffer) => {
      files.set(key, data);
    }),
    remove: vi.fn(async (keys: string[]) => {
      for (const key of keys) files.delete(key);
    }),
    publicUrl: (key: string) => `https://cdn.example/${key}`,
  };
  const processImage = vi.fn(async () => ({
    width: 800,
    height: 1000,
    url400: { width: 400, data: Buffer.from("400") },
    url800: { width: 800, data: Buffer.from("800") },
  }));
  return { state, calls, files, fetchFake, storage, processImage };
}

describe.skipIf(!databaseUrl)("syncInstagram (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  /** Runs `body` in a rolled-back transaction so the shared tables are left as they were. */
  function scenario(body: (ctx: ReturnType<typeof setup>) => Promise<void>) {
    return inRollback(async (tx) => {
      await body(setup(tx));
    });
  }

  function setup(tx: TestTx) {
    const world = fakeWorld();
    const db = tx as unknown as Db;
    const clock = { now: T0 };
    const sync = (seedToken: string | null = SEED) => {
      const deps: InstagramSyncDeps = {
        db,
        fetch: world.fetchFake as unknown as typeof fetch,
        processImage: world.processImage,
        storage: world.storage,
        now: () => clock.now,
        secret: SECRET,
        seedToken: seedToken ?? undefined,
      };
      return syncInstagram(deps);
    };
    const posts = () => db.select().from(socialPosts).orderBy(socialPosts.igMediaId);
    const auth = async () => (await db.select().from(instagramAuth).where(eq(instagramAuth.id, 1)))[0];
    return { world, db, clock, sync, posts, auth };
  }

  it("says not-connected, and calls nothing, when there is no token at all", async () => {
    await scenario(async ({ world, sync, posts }) => {
      for (const seed of [null, "", INSTAGRAM_TOKEN_PLACEHOLDER]) {
        expect(await sync(seed)).toEqual({ status: "not-connected", added: 0, removed: 0, refreshed: false });
      }
      expect(world.fetchFake).not.toHaveBeenCalled();
      expect(await posts()).toEqual([]);
    });
  });

  it("adopts the seed token (stored encrypted) and adds new posts", async () => {
    await scenario(async ({ world, sync, posts, auth }) => {
      world.state.media = [
        item("111"),
        item("222", { media_type: "VIDEO", media_url: "https://video.cdninstagram.com/v.mp4", thumbnail_url: "https://scontent.cdninstagram.com/t222.jpg" }),
        item("333", { media_type: "CAROUSEL_ALBUM" }),
      ];
      const result = await sync();
      expect(result).toEqual({ status: "ok", added: 3, removed: 0, refreshed: false });

      const rows = await posts();
      expect(rows.map((r) => [r.igMediaId, r.mediaType, r.hidden])).toEqual([
        ["111", "IMAGE", false],
        ["222", "VIDEO", false],
        ["333", "CAROUSEL_ALBUM", false],
      ]);
      expect(rows[0]).toMatchObject({
        url400: "https://cdn.example/social/111-400.webp",
        url800: "https://cdn.example/social/111-800.webp",
        width: 800,
        height: 1000,
        permalink: "https://www.instagram.com/p/111/",
      });
      expect(rows[0].postedAt.toISOString()).toBe("2026-10-30T12:00:00.000Z");
      expect([...world.files.keys()].sort()).toEqual(
        ["111", "222", "333"].flatMap((id) => [`social/${id}-400.webp`, `social/${id}-800.webp`]).sort(),
      );
      // A video's picture is its thumbnail, never the .mp4.
      expect(world.calls).toContain("https://scontent.cdninstagram.com/t222.jpg");
      expect(world.calls).not.toContain("https://video.cdninstagram.com/v.mp4");

      const stored = await auth();
      expect(stored.tokenEncrypted).not.toContain(SEED);
      expect(decryptToken(stored.tokenEncrypted, SECRET)).toBe(SEED);
      expect(stored.lastSyncAt).toEqual(T0);
      expect(stored.lastError).toBeNull();
    });
  });

  it("keeps hidden across syncs and does not download known posts again", async () => {
    await scenario(async ({ world, db, sync, posts }) => {
      world.state.media = [item("111"), item("222")];
      await sync();
      await db.update(socialPosts).set({ hidden: true }).where(eq(socialPosts.igMediaId, "111"));
      world.fetchFake.mockClear();
      world.processImage.mockClear();

      expect(await sync()).toMatchObject({ status: "ok", added: 0, removed: 0 });
      expect((await posts()).map((r) => [r.igMediaId, r.hidden])).toEqual([["111", true], ["222", false]]);
      expect(world.processImage).not.toHaveBeenCalled();
    });
  });

  it("deletes posts that left the newest 12, with their files", async () => {
    await scenario(async ({ world, sync, posts }) => {
      world.state.media = [item("111"), item("222")];
      await sync();
      world.state.media = [item("222"), item("333")];
      expect(await sync()).toMatchObject({ status: "ok", added: 1, removed: 1 });
      expect((await posts()).map((r) => r.igMediaId)).toEqual(["222", "333"]);
      expect(world.files.has("social/111-400.webp")).toBe(false);
      expect(world.files.has("social/111-800.webp")).toBe(false);
      expect(world.files.has("social/222-400.webp")).toBe(true);
    });
  });

  it("uses a system-user token (Unified login) on graph.facebook.com with our account id, and never renews it", async () => {
    await scenario(async ({ world, clock, sync, posts }) => {
      const systemUser = "EAAQsystemuser0123456789";
      world.state.media = [item("111"), item("222")];
      expect(await sync(systemUser)).toEqual({ status: "ok", added: 2, removed: 0, refreshed: false });
      const media = world.calls.filter((u) => u.includes("/media?"));
      expect(media).toHaveLength(1);
      expect(media[0]).toMatch(new RegExp(`^https://graph\\.facebook\\.com/v\\d+\\.\\d+/${INSTAGRAM_ACCOUNT_ID}/media\\?`));
      expect(media[0]).toContain(`access_token=${systemUser}`);
      expect((await posts()).map((p) => p.igMediaId)).toEqual(["111", "222"]);

      // Weeks later: still no renewal call, because these tokens never expire.
      clock.now = new Date(T0.getTime() + 5 * REFRESH_AFTER_MS);
      expect((await sync(systemUser)).refreshed).toBe(false);
      expect(world.calls.some((u) => u.includes("refresh_access_token"))).toBe(false);
      expect(world.calls.some((u) => u.startsWith("https://graph.instagram.com"))).toBe(false);
    });
  });

  it("renews the token only once it is more than 7 days old", async () => {
    await scenario(async ({ world, clock, sync, auth }) => {
      world.state.media = [item("111")];
      await sync();
      const refreshCalls = () => world.calls.filter((u) => u.includes("refresh_access_token"));

      clock.now = new Date(T0.getTime() + REFRESH_AFTER_MS - DAY);
      expect((await sync()).refreshed).toBe(false);
      expect(refreshCalls()).toHaveLength(0);

      clock.now = new Date(T0.getTime() + REFRESH_AFTER_MS + DAY);
      expect((await sync()).refreshed).toBe(true);
      expect(refreshCalls()).toHaveLength(1);
      expect(refreshCalls()[0]).toContain(`access_token=${SEED}`);
      expect(refreshCalls()[0]).toContain("grant_type=ig_refresh_token");
      const stored = await auth();
      expect(decryptToken(stored.tokenEncrypted, SECRET)).toBe(world.state.refreshedToken);
      expect(stored.refreshedAt).toEqual(clock.now);

      // The same, unchanged seed secret must not undo the renewal, and the renewed token is the one used.
      world.calls.length = 0;
      expect((await sync()).refreshed).toBe(false);
      expect(world.calls.find((u) => u.includes("/me/media"))).toContain(world.state.refreshedToken);
    });
  });

  it("lets a newly set seed secret replace the stored token", async () => {
    await scenario(async ({ world, sync, auth }) => {
      world.state.media = [item("111")];
      await sync();
      world.calls.length = 0;
      await sync("IGAAbrandnew987654321");
      expect(world.calls.find((u) => u.includes("/me/media"))).toContain("access_token=IGAAbrandnew987654321");
      expect(decryptToken((await auth()).tokenEncrypted, SECRET)).toBe("IGAAbrandnew987654321");
    });
  });

  it("records an Instagram error without throwing, and never stores the token", async () => {
    await scenario(async ({ world, sync, auth }) => {
      world.state.media = [item("111")];
      await sync();

      world.state.mediaStatus = 400;
      world.state.mediaBody = { error: { message: `Invalid OAuth access token ${SEED}`, code: 190 } };
      const result = await sync();
      expect(result.status).toBe("error");
      expect(result.error).toMatch(/no longer valid/);
      expect((await auth()).lastError).toBe(result.error);

      world.state.mediaBody = { error: { message: `Something odd access_token=${SEED} happened`, code: 2 } };
      const second = await sync();
      expect(second.status).toBe("error");
      expect(second.error).not.toContain(SEED);
      expect((await auth()).lastError).not.toContain(SEED);
    });
  });

  it("keeps a thrown network error's text (which may hold the URL and token) out of everything", async () => {
    await scenario(async ({ world, sync, auth }) => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const info = vi.spyOn(console, "info").mockImplementation(() => {});
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        world.state.media = [item("111")];
        await sync();
        world.state.throwOnFetch = "connect failed for URL";
        const result = await sync();
        expect(result).toMatchObject({ status: "error", error: "Could not reach Instagram" });
        const everything = JSON.stringify([result, await auth(), log.mock.calls, info.mock.calls, error.mock.calls]);
        expect(everything).not.toContain(SEED);
      } finally {
        log.mockRestore();
        info.mockRestore();
        error.mockRestore();
      }
    });
  });

  it("blocks a picture on any other host and says so", async () => {
    await scenario(async ({ world, sync, posts, auth }) => {
      world.state.media = [
        item("111", { media_url: "https://evil.example.com/111.jpg" }),
        item("222", { media_url: "http://scontent.cdninstagram.com/222.jpg" }),
        item("333"),
      ];
      const result = await sync();
      expect(result).toMatchObject({ status: "ok", added: 1, error: "2 pictures could not be copied" });
      expect((await posts()).map((r) => r.igMediaId)).toEqual(["333"]);
      expect(world.calls.some((u) => u.includes("evil.example.com"))).toBe(false);
      expect(world.calls.some((u) => u.startsWith("http://"))).toBe(false);
      expect((await auth()).lastError).toBe("2 pictures could not be copied");
    });
  });

  it("refuses a picture bigger than the cap", async () => {
    await scenario(async ({ world, sync, posts }) => {
      world.state.media = [item("111")];
      world.fetchFake.mockImplementationOnce(async (input) => {
        world.calls.push(String(input));
        return Response.json({ data: [{ ...world.state.media[0], permalink: "https://www.instagram.com/p/111/", timestamp: "2026-10-30T12:00:00+0000" }] });
      });
      world.fetchFake.mockImplementationOnce(async () => new Response("x", { headers: { "content-length": String(50 * 1024 * 1024) } }));
      const result = await sync();
      expect(result.added).toBe(0);
      expect(result.error).toBe("1 picture could not be copied");
      expect(await posts()).toEqual([]);
    });
  });
});

describe("isAllowedImageUrl", () => {
  it("allows only https on Instagram and Facebook CDN hosts", () => {
    expect(isAllowedImageUrl("https://scontent-sjc3-1.cdninstagram.com/v/t51/a.jpg?x=1")).toBe(true);
    expect(isAllowedImageUrl("https://scontent.xx.fbcdn.net/a.jpg")).toBe(true);
    expect(isAllowedImageUrl("https://cdninstagram.com/a.jpg")).toBe(true);
    expect(isAllowedImageUrl("http://scontent.cdninstagram.com/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("https://evil.example.com/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("https://evilcdninstagram.com/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("https://scontent.cdninstagram.com.evil.com/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("https://user:pass@scontent.cdninstagram.com/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("not a url")).toBe(false);
  });
});

describe("tokenKind", () => {
  it("tells Instagram Login tokens from Facebook and system-user tokens by their first letters", () => {
    expect(tokenKind("IGAAabc")).toBe("instagram");
    expect(tokenKind("IGQWabc")).toBe("instagram");
    expect(tokenKind("EAAQabc")).toBe("facebook");
  });
});

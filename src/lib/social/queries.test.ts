import { afterAll, describe, expect, it } from "vitest";
import { createTestDb, databaseUrl } from "@/lib/catalog/test-db";
import { socialPosts, type Db } from "@/lib/db";
import { processSocialImage } from "@/lib/images/process";
import { getVisibleSocialPosts } from "./queries";

const post = (id: string, postedAt: string, hidden = false) => ({
  igMediaId: id,
  permalink: `https://www.instagram.com/p/${id}/`,
  mediaType: "IMAGE",
  url400: `https://cdn.example/social/${id}-400.webp`,
  url800: `https://cdn.example/social/${id}-800.webp`,
  width: 800,
  height: 1000,
  postedAt: new Date(postedAt),
  hidden,
});

describe.skipIf(!databaseUrl)("getVisibleSocialPosts (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  it("returns the non-hidden posts, newest first, up to the limit", async () => {
    await inRollback(async (tx) => {
      const db = tx as unknown as Db;
      await db.delete(socialPosts);
      await db.insert(socialPosts).values([
        post("1", "2026-10-01T00:00:00Z"),
        post("2", "2026-10-03T00:00:00Z", true),
        post("3", "2026-10-02T00:00:00Z"),
        post("4", "2026-10-04T00:00:00Z"),
      ]);
      const all = await getVisibleSocialPosts(12, db);
      expect(all.map((p) => p.permalink.split("/").at(-2))).toEqual(["4", "3", "1"]);
      expect(all[0]).toEqual({
        url400: "https://cdn.example/social/4-400.webp",
        url800: "https://cdn.example/social/4-800.webp",
        width: 800,
        height: 1000,
        permalink: "https://www.instagram.com/p/4/",
        alt: "Instagram post from Mon Mon",
      });
      expect(await getVisibleSocialPosts(2, db)).toHaveLength(2);
    });
  });
});

describe("processSocialImage", () => {
  it("makes only the 400 and 800 wide WebP variants", async () => {
    const { default: sharp } = await import("sharp");
    const input = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: "#aabbcc" } })
      .jpeg()
      .toBuffer();
    const out = await processSocialImage(input);
    expect(out.variants.map((v) => v.width)).toEqual([400, 800]);
    expect(out).toMatchObject({ width: 800, height: 1000 });
    expect(out.url400.width).toBe(400);
    expect((await sharp(out.url800.data).metadata()).format).toBe("webp");
  });

  it("does not upscale a small picture", async () => {
    const { default: sharp } = await import("sharp");
    const input = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#aabbcc" } })
      .png()
      .toBuffer();
    const out = await processSocialImage(input);
    expect(out.variants.map((v) => v.width)).toEqual([300]);
    expect(out.width).toBe(300);
  });
});

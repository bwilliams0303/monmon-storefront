// Copies Mon Mon's newest Instagram posts into our own storage (once a day, from the InstagramSync
// Lambda; also from the admin's "Refresh now"). Runs outside Next.js too, so: no "server-only", no
// "@/" imports, and everything it touches comes in through `deps` (like src/lib/welcome/offer.ts).
//
// Two kinds of token work, told apart by their first letters (tokenKind):
// - "facebook" (EAA...): the system-user token Meta's "API setup with Unified login" gives newer apps
//   (2026-11). It never expires, so it is never renewed. It is used on graph.facebook.com with our
//   Instagram account's id: GET /<version>/<INSTAGRAM_ACCOUNT_ID>/media?fields=...
//   https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
// - "instagram" (IG...): the older "Instagram API with Instagram Login" token, used on graph.instagram.com
//   as GET /me/media, and renewed weekly with GET /refresh_access_token?grant_type=ig_refresh_token
//   (60-day life; renewal needs a token at least 24 hours old and not yet expired).
//   https://developers.facebook.com/docs/instagram-platform/reference/refresh_access_token
// Meta's examples pass the token as the `access_token` query parameter, so that is what is used. The
// token therefore sits in a URL: no error text from here ever includes a URL, and every message is
// scrubbed of the token before it is stored or logged.
import { eq, inArray, notInArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db";
import { instagramAuth, socialPosts } from "../db/schema";
import { decryptToken, encryptToken, hashSeed } from "./crypto";

/** The InstagramAccessToken secret cannot be blank in Parameter Store, so "not set" is this value. */
export const INSTAGRAM_TOKEN_PLACEHOLDER = "not-set";
export const POSTS_TO_KEEP = 12;
export const REFRESH_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 20_000;
const API_TIMEOUT_MS = 15_000;
const INSTAGRAM_API = "https://graph.instagram.com";
/** A pinned Graph API version: Meta supports each one for about two years. */
const FACEBOOK_API = "https://graph.facebook.com/v23.0";
/** @wearmonmon's Instagram account id (not a secret; shown in the Meta app's Instagram setup). */
export const INSTAGRAM_ACCOUNT_ID = "17841431219826890";

/** Instagram Login tokens start with "IG"; Facebook and system-user tokens (EAA...) are the other kind. */
export function tokenKind(token: string): "instagram" | "facebook" {
  return token.startsWith("IG") ? "instagram" : "facebook";
}

/** Pictures may only come from Instagram's own CDN hosts, over https. */
export function isAllowedImageUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return ["cdninstagram.com", "fbcdn.net"].some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export function socialKey(igMediaId: string, width: number): string {
  return `social/${igMediaId}-${width}.webp`;
}

export type SocialStorage = {
  put(key: string, data: Buffer): Promise<void>;
  /** Missing keys are not an error. */
  remove(keys: string[]): Promise<void>;
  publicUrl(key: string): string;
};

export type SocialImage = {
  width: number;
  height: number;
  url400: { width: number; data: Buffer };
  url800: { width: number; data: Buffer };
};

export type InstagramSyncDeps = {
  db: Db;
  fetch: typeof fetch;
  processImage: (input: Buffer) => Promise<SocialImage>;
  storage: SocialStorage;
  now: () => Date;
  /** PASSWORD_RESET_SECRET: the key material for encrypting the stored token. */
  secret: string;
  /** The InstagramAccessToken secret's value. Empty, missing or the placeholder means "not set". */
  seedToken?: string;
};

export type InstagramSyncResult = {
  status: "ok" | "not-connected" | "error";
  added: number;
  removed: number;
  refreshed: boolean;
  /** Short text for the admin page; never contains the token. */
  error?: string;
};

const mediaItem = z.object({
  id: z.string().regex(/^\d+$/),
  media_type: z.string().min(1),
  media_url: z.string().optional(),
  thumbnail_url: z.string().optional(),
  permalink: z.string().url(),
  timestamp: z.string(),
});
type MediaItem = z.infer<typeof mediaItem>;

const apiError = z.object({ error: z.object({ message: z.string().optional(), code: z.number().optional() }) });

/** Removes the token (and anything shaped like an access_token parameter) and caps the length. */
function clean(text: string, tokens: readonly string[]): string {
  let out = text.replace(/access_token=[^&\s"']*/gi, "access_token=[removed]");
  for (const token of tokens) if (token) out = out.split(token).join("[removed]");
  return out.length > 200 ? `${out.slice(0, 200)}...` : out;
}

class SyncError extends Error {}

/**
 * Only our own plain sentences are kept. Anything else (a database or Zod error can be long and can
 * quote values) becomes a generic line, so nothing sensitive can reach last_error or a log.
 */
function describeError(error: unknown, tokens: readonly string[]): string {
  const ours = error instanceof SyncError || (error instanceof Error && error.message.startsWith("The stored Instagram token"));
  return ours
    ? clean((error as Error).message, tokens)
    : "Something unexpected went wrong, or Instagram sent an answer this site did not understand";
}

async function callApi(deps: InstagramSyncDeps, url: string, tokens: readonly string[]): Promise<unknown> {
  let response: Response;
  try {
    response = await deps.fetch(url, { signal: AbortSignal.timeout(API_TIMEOUT_MS) });
  } catch {
    // Never the thrown error's text: some runtimes put the URL (with the token) in it.
    throw new SyncError("Could not reach Instagram");
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Handled below: an unreadable body is an error whatever the status.
  }
  if (!response.ok) {
    const parsed = apiError.safeParse(body);
    if (parsed.success && parsed.data.error.code === 190) {
      throw new SyncError("Instagram says the token is no longer valid. Set a new InstagramAccessToken.");
    }
    const message = parsed.success ? parsed.data.error.message : undefined;
    throw new SyncError(clean(`Instagram refused the request (${response.status})${message ? `: ${message}` : ""}`, tokens));
  }
  if (body === null) throw new SyncError("Instagram sent an answer that could not be read");
  return body;
}

async function download(deps: InstagramSyncDeps, url: string): Promise<Buffer> {
  if (!isAllowedImageUrl(url)) throw new SyncError("Picture is not on an Instagram host");
  const response = await deps.fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (response.url && !isAllowedImageUrl(response.url)) throw new SyncError("Picture moved to a host that is not allowed");
  if (!response.ok || !response.body) throw new SyncError(`Picture download failed (${response.status})`);
  const declared = Number(response.headers.get("content-length"));
  if (declared > MAX_DOWNLOAD_BYTES) throw new SyncError("Picture is too large");
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_DOWNLOAD_BYTES) {
      await reader.cancel();
      throw new SyncError("Picture is too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** The picture to copy: the thumbnail for videos (Reels included), otherwise the media itself (an album's cover). */
function pictureUrl(item: MediaItem): string | undefined {
  return item.media_type === "VIDEO" ? item.thumbnail_url : item.media_url;
}

/**
 * One full sync. Never throws: a problem becomes `status: "error"` with short text, also stored in
 * instagram_auth.last_error for the admin page. Posts already stored keep their `hidden` choice.
 */
export async function syncInstagram(deps: InstagramSyncDeps): Promise<InstagramSyncResult> {
  const result: InstagramSyncResult = { status: "ok", added: 0, removed: 0, refreshed: false };
  const tokens: string[] = [];
  try {
    const now = deps.now();
    const { db } = deps;
    const [stored] = await db.select().from(instagramAuth).where(eq(instagramAuth.id, 1));

    // Which token: a newly set secret wins; otherwise the (possibly renewed) one we stored.
    const seed = deps.seedToken?.trim();
    let token: string;
    let refreshedAt: Date;
    if (seed && seed !== INSTAGRAM_TOKEN_PLACEHOLDER && hashSeed(seed) !== stored?.seedHash) {
      token = seed;
      refreshedAt = now;
      tokens.push(token);
      const values = {
        tokenEncrypted: encryptToken(token, deps.secret),
        refreshedAt: now,
        seedHash: hashSeed(seed),
        lastError: null,
      };
      await db
        .insert(instagramAuth)
        .values({ id: 1, ...values })
        .onConflictDoUpdate({ target: instagramAuth.id, set: values });
    } else if (stored) {
      token = decryptToken(stored.tokenEncrypted, deps.secret);
      refreshedAt = stored.refreshedAt;
      tokens.push(token);
    } else {
      return { ...result, status: "not-connected" };
    }

    // Instagram Login tokens: renew weekly, well inside the 60-day life. A failed renewal is remembered
    // but does not stop the sync. System-user tokens never expire, so they are never renewed.
    let refreshProblem: string | undefined;
    if (tokenKind(token) === "instagram" && now.getTime() - refreshedAt.getTime() > REFRESH_AFTER_MS) {
      try {
        const body = z
          .object({ access_token: z.string().min(1) })
          .parse(
            await callApi(
              deps,
              `${INSTAGRAM_API}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`,
              tokens,
            ),
          );
        token = body.access_token;
        tokens.push(token);
        await db
          .update(instagramAuth)
          .set({ tokenEncrypted: encryptToken(token, deps.secret), refreshedAt: now })
          .where(eq(instagramAuth.id, 1));
        result.refreshed = true;
      } catch (error) {
        refreshProblem = `Could not renew the token: ${describeError(error, tokens)}`;
      }
    }

    const fields = "id,media_type,media_url,thumbnail_url,permalink,timestamp";
    const mediaPath = tokenKind(token) === "instagram" ? `${INSTAGRAM_API}/me/media` : `${FACEBOOK_API}/${INSTAGRAM_ACCOUNT_ID}/media`;
    const body = await callApi(
      deps,
      `${mediaPath}?fields=${fields}&limit=${POSTS_TO_KEEP}&access_token=${encodeURIComponent(token)}`,
      tokens,
    );
    const rawItems = z.object({ data: z.array(z.unknown()) }).parse(body).data;
    const items = rawItems.flatMap((raw) => {
      const parsed = mediaItem.safeParse(raw);
      return parsed.success ? [parsed.data] : [];
    });

    const have = new Set((await db.select({ id: socialPosts.igMediaId }).from(socialPosts)).map((row) => row.id));
    let failed = 0;
    for (const item of items) {
      if (have.has(item.id)) continue;
      const url = pictureUrl(item);
      if (!url) continue;
      const keys: string[] = [];
      try {
        const image = await deps.processImage(await download(deps, url));
        // Keys are named by role (400, 800), not actual width: a small source gives two copies of one
        // size, and a delete must always find both files.
        for (const [nominal, variant] of [[400, image.url400], [800, image.url800]] as const) {
          const key = socialKey(item.id, nominal);
          keys.push(key);
          await deps.storage.put(key, variant.data);
        }
        await db
          .insert(socialPosts)
          .values({
            igMediaId: item.id,
            permalink: item.permalink,
            mediaType: item.media_type,
            url400: deps.storage.publicUrl(socialKey(item.id, 400)),
            url800: deps.storage.publicUrl(socialKey(item.id, 800)),
            width: image.width,
            height: image.height,
            postedAt: new Date(item.timestamp),
            fetchedAt: now,
          })
          .onConflictDoNothing();
        result.added++;
      } catch {
        failed++;
        await deps.storage.remove(keys).catch(() => {});
      }
    }

    // Posts that left the newest 12: files first, so a failed delete leaves the row to retry tomorrow.
    const current = items.map((item) => item.id);
    const stale = await db
      .select({ id: socialPosts.igMediaId })
      .from(socialPosts)
      .where(current.length > 0 ? notInArray(socialPosts.igMediaId, current) : undefined);
    if (stale.length > 0) {
      const ids = stale.map((row) => row.id);
      await deps.storage.remove(ids.flatMap((id) => [socialKey(id, 400), socialKey(id, 800)]));
      await db.delete(socialPosts).where(inArray(socialPosts.igMediaId, ids));
      result.removed = ids.length;
    }

    const problems = [
      refreshProblem,
      failed > 0 ? `${failed} ${failed === 1 ? "picture" : "pictures"} could not be copied` : undefined,
    ].filter(Boolean);
    if (problems.length > 0) result.error = problems.join(". ");
    await record(deps, now, result.error ?? null);
    return result;
  } catch (error) {
    const text = describeError(error, tokens);
    await record(deps, deps.now(), text).catch(() => {});
    return { ...result, status: "error", error: text };
  }
}

async function record(deps: InstagramSyncDeps, now: Date, lastError: string | null): Promise<void> {
  await deps.db.update(instagramAuth).set({ lastSyncAt: now, lastError }).where(eq(instagramAuth.id, 1));
}

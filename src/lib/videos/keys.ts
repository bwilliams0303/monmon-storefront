// Object keys for product videos. Pure functions, shared by the transcoders, the actions and tests.
// Everything an upload makes before it is in the gallery lives under uploads/videos/<token>/ (the
// bucket expires `uploads/` after a day); the finished MP4 goes next to the product photos.

export const UPLOADS_PREFIX = "uploads/videos/";

export function sourceKeyFor(token: string): string {
  return `${UPLOADS_PREFIX}${token}/source`;
}

/** The random token inside a source key, or undefined if the key isn't one of ours. */
export function tokenFromSourceKey(key: string): string | undefined {
  const match = /^uploads\/videos\/([0-9a-f-]{36})\/source$/.exec(key);
  return match?.[1];
}

export function mp4KeyFor(productId: number, token: string): string {
  return `products/${productId}/${token}.mp4`;
}

/** MediaConvert appends a frame number and ".jpg" to this, so the real key is found by prefix. */
export function coverPrefixFor(token: string): string {
  return `${UPLOADS_PREFIX}${token}/cover`;
}

/** Everything temporary for one upload. */
export function tempPrefixFor(token: string): string {
  return `${UPLOADS_PREFIX}${token}/`;
}

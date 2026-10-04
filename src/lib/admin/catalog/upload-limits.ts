// Shared by the browser uploader, the upload server action and next.config.ts. No imports and no
// "server-only" on purpose: it is bundled into client code and loaded from the Next config.

/**
 * Production runs on Lambda behind CloudFront. A request body larger than 6 MB is rejected there
 * (and Lambda base64-encodes the body, which adds a third), so a request has to stay under about
 * 4.5 MB of raw bytes. One photo per request, at most this many bytes, leaves room for the
 * multipart overhead. The browser downscales photos well below this before uploading.
 */
export const MAX_UPLOAD_FILE_BYTES = 4 * 1024 * 1024;

/** Server action and proxy body limit (next.config.ts): the file limit plus multipart overhead. */
export const UPLOAD_BODY_LIMIT = "4.5mb";

/** Shown by both the browser and the server when a photo is still too big to send. */
export const tooLargeMessage = (name?: string) =>
  `${name ? `"${name}"` : "That photo"} is too large even after resizing. Try a smaller one.`;

/** The browser shrinks photos until the longest edge is at most this many pixels. */
export const MAX_UPLOAD_EDGE_PX = 2400;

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

// ---- Videos ----
// Videos never pass through the server: the browser uploads them straight to S3 with a presigned
// URL (src/lib/admin/catalog/video-actions.ts), so the 4.5 MB request limit above does not apply.

/** Largest original video accepted. Phone clips of a minute or two are well under this. */
export const MAX_VIDEO_SOURCE_BYTES = 500 * 1024 * 1024;

/** Only the first this-many seconds of a video are kept. */
export const VIDEO_CLIP_SECONDS = 60;

/** Video types phones and cameras produce (.mp4, .mov incl. iPhone HEVC, .m4v). */
export const VIDEO_CONTENT_TYPES = ["video/mp4", "video/quicktime", "video/x-m4v"] as const;

export const VIDEO_FILE_ACCEPT = "video/mp4,video/quicktime,video/x-m4v,.mp4,.mov,.m4v";

/** The photo uploader hands these to the video path, everything else to the photo path. */
export const isVideoFile = (file: { name: string; type: string }) =>
  file.type.startsWith("video/") || /\.(mp4|mov|m4v)$/i.test(file.name);

export const VIDEO_NOTE = `Videos play without sound and are trimmed to ${VIDEO_CLIP_SECONDS} seconds.`;

export const videoTooLargeMessage = (name?: string) =>
  `${name ? `"${name}"` : "That video"} is too large (the limit is ${MAX_VIDEO_SOURCE_BYTES / 1024 / 1024} MB). Try a shorter clip.`;

export const VIDEO_FORMAT_HELP = "Videos must be MP4 or MOV files, like the ones a phone records.";

/** The Content-Type to upload a video with (some browsers leave `type` empty for .mov). */
export function videoContentType(file: { name: string; type: string }): string {
  if ((VIDEO_CONTENT_TYPES as readonly string[]).includes(file.type)) return file.type;
  return /\.mov$/i.test(file.name) ? "video/quicktime" : "video/mp4";
}

/** How long a browser upload may sit unfinished before it is treated as abandoned. */
export const VIDEO_UPLOAD_ABANDON_MS = 60 * 60 * 1000;

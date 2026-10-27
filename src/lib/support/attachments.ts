import { MAX_PHOTO_BYTES, MAX_PHOTOS, MAX_PHOTOS_TOTAL_BYTES } from "./constants";

export type PhotoType = "image/jpeg" | "image/png" | "image/webp";

const EXTENSION: Record<PhotoType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** What the bytes are, from the file signature. The declared MIME type and file name are ignored. */
export function detectPhotoType(bytes: Uint8Array): PhotoType | null {
  const startsWith = (signature: number[], offset = 0) =>
    bytes.length >= offset + signature.length && signature.every((byte, i) => bytes[offset + i] === byte);
  if (startsWith([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  // "RIFF" + 4 size bytes + "WEBP"
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

/** A safe attachment name: basename only, [A-Za-z0-9._-], at most 80 characters, extension from the real type. */
export function safeFilename(declared: string, type: PhotoType, fallbackIndex: number): string {
  const base = declared.split(/[\\/]/).pop() ?? "";
  const stem = base
    .replace(/\.[^.]*$/, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "")
    .replace(/_{2,}/g, "_");
  const extension = `.${EXTENSION[type]}`;
  const kept = (stem || `photo-${fallbackIndex + 1}`).slice(0, 80 - extension.length);
  return `${kept}${extension}`;
}

export type Attachment = { filename: string; contentType: PhotoType; content: Buffer };

export type AttachmentResult = { ok: true; attachments: Attachment[] } | { ok: false; message: string };

/** The files that were really chosen: an empty file input still submits one empty, unnamed file. */
export function chosenFiles(values: FormDataEntryValue[]): File[] {
  return values.filter((value): value is File => typeof value !== "string" && value.size > 0);
}

/** Checks everything the browser claims, because the server can't trust the browser. */
export async function validateAttachments(files: File[]): Promise<AttachmentResult> {
  if (files.length === 0) return { ok: true, attachments: [] };
  if (files.length > MAX_PHOTOS) return { ok: false, message: `You can attach at most ${MAX_PHOTOS} photos.` };

  let total = 0;
  const attachments: Attachment[] = [];
  const used = new Set<string>();
  for (const [index, file] of files.entries()) {
    if (file.size >= MAX_PHOTO_BYTES) {
      return { ok: false, message: "One of your photos is too large. Try a smaller one." };
    }
    const content = Buffer.from(await file.arrayBuffer());
    total += content.length;
    if (content.length >= MAX_PHOTO_BYTES || total > MAX_PHOTOS_TOTAL_BYTES) {
      return { ok: false, message: "Your photos are too large together. Remove one or choose smaller photos." };
    }
    const type = detectPhotoType(content);
    if (!type) return { ok: false, message: "Only JPEG, PNG or WebP photos can be attached." };

    let filename = safeFilename(file.name, type, index);
    if (used.has(filename)) filename = safeFilename(`${index + 1}-${filename}`, type, index);
    used.add(filename);
    attachments.push({ filename, contentType: type, content });
  }
  return { ok: true, attachments };
}

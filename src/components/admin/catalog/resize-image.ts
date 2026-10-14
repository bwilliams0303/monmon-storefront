import { MAX_UPLOAD_EDGE_PX, MAX_UPLOAD_FILE_BYTES } from "@/lib/admin/catalog/upload-limits";

const QUALITY = 0.9;

/** Target size: the longest edge becomes at most `maxEdge`, aspect ratio kept, never scaled up. */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number = MAX_UPLOAD_EDGE_PX,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function renamed(name: string, type: string): string {
  const ext = type === "image/webp" ? "webp" : "jpg";
  const base = name.replace(/\.[^./\\]+$/, "") || "photo";
  return `${base}.${ext}`;
}

async function encode(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  type: "image/webp" | "image/jpeg",
): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  if (type === "image/jpeg") {
    // JPEG has no transparency; without this a transparent PNG would turn black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(bitmap, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, QUALITY));
  // A browser that cannot encode the requested type silently hands back a PNG.
  return blob && blob.type === type ? blob : null;
}

/**
 * Shrinks a photo in the browser before upload so the request fits the Lambda body limit: longest
 * edge at most 2400 px, re-encoded as WebP (JPEG if the browser cannot) at 0.9 quality. The bitmap
 * is decoded with the EXIF orientation applied, so the result is upright (the re-encoded file has no
 * EXIF). A photo that is already small enough is sent untouched. If the browser cannot decode the
 * file (or anything else goes wrong) the original is returned and the server decides.
 */
export async function resizeForUpload(file: File): Promise<File> {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const target = fitWithin(bitmap.width, bitmap.height);
    const unchanged = target.width === bitmap.width && target.height === bitmap.height;
    if (unchanged && file.size <= MAX_UPLOAD_FILE_BYTES) return file;

    const blob =
      (await encode(bitmap, target.width, target.height, "image/webp")) ??
      (await encode(bitmap, target.width, target.height, "image/jpeg"));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], renamed(file.name, blob.type), { type: blob.type, lastModified: file.lastModified });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}

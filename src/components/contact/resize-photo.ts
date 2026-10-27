import { fitWithin } from "@/components/admin/catalog/resize-image";
import { CLIENT_PHOTOS_TOTAL_BYTES, MAX_PHOTOS, PHOTO_JPEG_QUALITY, PHOTO_MAX_EDGE_PX } from "@/lib/support/constants";

/** Tried in turn until a photo is small enough: longest edge in pixels, JPEG quality. */
const ATTEMPTS: readonly (readonly [number, number])[] = [
  [PHOTO_MAX_EDGE_PX, PHOTO_JPEG_QUALITY],
  [PHOTO_MAX_EDGE_PX, 0.7],
  [1600, 0.7],
  [1200, 0.6],
];

/** Each photo's share of the request, so three photos together stay near the 4 MB target. */
const PER_PHOTO_BUDGET = Math.floor(CLIENT_PHOTOS_TOTAL_BYTES / MAX_PHOTOS);

export function renameToJpeg(name: string): string {
  const base = name.replace(/\.[^./\\]+$/, "").replace(/[^A-Za-z0-9._-]+/g, "_") || "photo";
  return `${base}.jpg`;
}

async function encode(bitmap: ImageBitmap, edge: number, quality: number): Promise<Blob | null> {
  const { width, height } = fitWithin(bitmap.width, bitmap.height, edge);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  // JPEG has no transparency; without this a transparent PNG would turn black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  return blob && blob.type === "image/jpeg" ? blob : null;
}

/**
 * Shrinks a photo in the browser before it is sent, so the request fits Lambda's body limit: longest
 * edge at most 2000 px, always re-encoded as JPEG at about 0.85 (smaller steps if it is still big).
 * Re-encoding also drops the EXIF block, including any GPS location; the bitmap is decoded with its
 * orientation applied so the photo stays upright. Returns null when the browser can't read the file.
 */
export async function preparePhoto(file: File): Promise<File | null> {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    let smallest: Blob | null = null;
    for (const [edge, quality] of ATTEMPTS) {
      const blob = await encode(bitmap, edge, quality);
      if (!blob) continue;
      if (!smallest || blob.size < smallest.size) smallest = blob;
      if (blob.size <= PER_PHOTO_BUDGET) break;
    }
    if (!smallest) return null;
    return new File([smallest], renameToJpeg(file.name), { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

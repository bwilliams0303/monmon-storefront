import { INT4_MAX } from "@/lib/ids";
import { absoluteUrl } from "@/lib/site";

// Emails show product pictures as JPEG: the stored images are WebP, which Outlook for desktop
// cannot display. The JPEG is made on request by /email-images/<image id>.jpg (see email-jpeg.ts).

/** The absolute URL of the JPEG copy of the stored image with this id. */
export function emailImageUrl(imageId: number): string {
  return absoluteUrl(`/email-images/${imageId}.jpg`);
}

/** The image id in a "<id>.jpg" path segment, or null for anything else. */
export function parseEmailImageFile(file: string): number | null {
  const match = /^([1-9]\d{0,9})\.jpg$/.exec(file);
  if (!match) return null;
  const id = Number(match[1]);
  return id <= INT4_MAX ? id : null;
}

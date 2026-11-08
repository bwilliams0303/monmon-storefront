import "server-only";
import { eq } from "drizzle-orm";
import { images, type Db } from "@/lib/db";
import { reportError } from "@/lib/monitoring";
import { safeHttpUrl } from "@/lib/orders/display";
import { absoluteUrl } from "@/lib/site";
import { parseEmailImageFile } from "./email-url";

/** Longest we wait for the stored image, and the most we read of it. A 400px WebP is a few KB. */
const FETCH_TIMEOUT_MS = 8000;
const MAX_SOURCE_BYTES = 5 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 4_000_000;
const JPEG_QUALITY = 82;

/** A JPEG for an email: flat white behind any transparency, orientation applied, never enlarged. */
export async function toEmailJpeg(source: Buffer): Promise<Buffer> {
  // Loaded here so a missing native binary fails this request alone (see process.ts).
  const { default: sharp } = await import("sharp");
  return sharp(source, { limitInputPixels: MAX_SOURCE_PIXELS, failOn: "error" })
    .rotate()
    .resize({ width: 400, withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: JPEG_QUALITY })
    .toBuffer();
}

export type EmailImageResult = { status: 200; body: Buffer } | { status: 404 | 502 };

/**
 * The JPEG for `/email-images/<file>`. Only images that exist in the `images` table are served,
 * and only from the URL stored there (never one taken from the request), so the route cannot be
 * used to fetch or convert anything else. The route sends long immutable cache headers: an
 * image's file never changes (every upload gets a new random key).
 */
export async function loadEmailJpeg(
  db: Db,
  file: string,
  fetchImage: typeof fetch = fetch,
): Promise<EmailImageResult> {
  const id = parseEmailImageFile(file);
  if (id === null) return { status: 404 };
  const [row] = await db.select({ url: images.url400 }).from(images).where(eq(images.id, id));
  if (!row) return { status: 404 };

  const source = safeHttpUrl(absoluteUrl(row.url));
  if (!source) return { status: 404 };
  try {
    const response = await fetchImage(source, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) return { status: 502 };
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_SOURCE_BYTES) return { status: 502 };
    return { status: 200, body: await toEmailJpeg(bytes) };
  } catch (error) {
    reportError(error, { label: `Could not make the email JPEG for image ${id}` });
    return { status: 502 };
  }
}

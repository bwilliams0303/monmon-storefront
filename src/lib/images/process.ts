// No "server-only" here: the Instagram sync Lambda (src/jobs/instagram-sync.ts) runs this outside Next.js.
// It touches no secrets and no environment, so the guard added nothing.
import type { Metadata } from "sharp";

/** Widths of the three stored variants (url_400, url_800, url_1600). */
export const VARIANT_WIDTHS = [400, 800, 1600] as const;
export type VariantWidth = (typeof VARIANT_WIDTHS)[number];

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
/** Longest allowed side of the input, in pixels. */
export const MAX_IMAGE_DIMENSION = 12_000;
/** Decode limit (pixels) so a small file can't expand into huge memory use. */
const MAX_IMAGE_PIXELS = 80_000_000;
const WEBP_QUALITY = 80;

// sharp reports AVIF (and HEIC) as "heif"; the compression field tells them apart.
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp", "avif"]);

export class ImageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageValidationError";
  }
}

export type ProcessedVariant = {
  width: number;
  height: number;
  data: Buffer;
};

export type ProcessedImage = {
  /** Dimensions of the source after applying EXIF orientation. */
  original: { width: number; height: number };
  /**
   * Distinct variants, ascending by width. Never upscaled, so a small source
   * yields fewer than three.
   */
  variants: ProcessedVariant[];
  /** The variant serving each URL column; entries may share one variant. */
  bySize: Record<VariantWidth, ProcessedVariant>;
};

/**
 * Validates `input` as a real JPEG/PNG/WebP/AVIF (by content, not name or
 * client MIME type) and produces sRGB WebP variants with metadata stripped
 * and EXIF orientation applied.
 */
export async function processImage(input: Buffer): Promise<ProcessedImage> {
  const { original, variants } = await renderVariants(input, VARIANT_WIDTHS);
  const find = (target: number) =>
    variants.find((v) => v.width === Math.min(target, original.width))!;
  return {
    original,
    variants,
    bySize: { 400: find(400), 800: find(800), 1600: find(1600) },
  };
}

/** Widths of the Instagram thumbnails (social_posts.url_400 and url_800). */
export const SOCIAL_WIDTHS = [400, 800] as const;

/** Same validation and WebP output as `processImage`, but only the 400 and 800 wide variants. */
export async function processSocialImage(
  input: Buffer,
): Promise<{ width: number; height: number; url400: ProcessedVariant; url800: ProcessedVariant; variants: ProcessedVariant[] }> {
  const { original, variants } = await renderVariants(input, SOCIAL_WIDTHS);
  const find = (target: number) =>
    variants.find((v) => v.width === Math.min(target, original.width))!;
  const url800 = find(800);
  return { width: url800.width, height: url800.height, url400: find(400), url800, variants };
}

async function renderVariants(
  input: Buffer,
  targetWidths: readonly number[],
): Promise<{ original: { width: number; height: number }; variants: ProcessedVariant[] }> {
  if (input.length === 0) throw new ImageValidationError("Image is empty");
  if (input.length > MAX_IMAGE_BYTES) {
    throw new ImageValidationError(
      `Image is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB`,
    );
  }

  // Loaded here, not at the top of the file, so a missing native binary fails this upload alone
  // instead of breaking every module that imports this one.
  const { default: sharp } = await import("sharp");
  const open = () =>
    sharp(input, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: "error" });

  let meta: Metadata;
  try {
    meta = await open().metadata();
  } catch {
    throw new ImageValidationError("File is not a valid image");
  }

  const format = meta.format === "heif" && meta.compression === "av1"
    ? "avif"
    : meta.format;
  if (!format || !ALLOWED_FORMATS.has(format)) {
    throw new ImageValidationError("Image must be a JPEG, PNG, WebP or AVIF");
  }

  // EXIF orientations 5-8 swap width and height.
  const swapped = (meta.orientation ?? 1) >= 5;
  const originalWidth = (swapped ? meta.height : meta.width) ?? 0;
  const originalHeight = (swapped ? meta.width : meta.height) ?? 0;
  if (originalWidth < 1 || originalHeight < 1) {
    throw new ImageValidationError("File is not a valid image");
  }
  if (
    originalWidth > MAX_IMAGE_DIMENSION ||
    originalHeight > MAX_IMAGE_DIMENSION
  ) {
    throw new ImageValidationError(
      `Image dimensions exceed ${MAX_IMAGE_DIMENSION}px`,
    );
  }

  // Cap at the source width (no upscaling) and render each distinct width once.
  const widths = [
    ...new Set(targetWidths.map((w) => Math.min(w, originalWidth))),
  ];
  let variants: ProcessedVariant[];
  try {
    variants = await Promise.all(
      widths.map(async (width) => {
        const { data, info } = await open()
          .autoOrient()
          .resize({ width, withoutEnlargement: true })
          .toColorspace("srgb")
          .webp({ quality: WEBP_QUALITY })
          .toBuffer({ resolveWithObject: true });
        return { width: info.width, height: info.height, data };
      }),
    );
  } catch {
    throw new ImageValidationError("Image could not be processed");
  }

  return { original: { width: originalWidth, height: originalHeight }, variants };
}

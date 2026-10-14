import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  ImageValidationError,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_DIMENSION,
  processImage,
} from "./process";

function solid(width: number, height: number) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 200, g: 30, b: 60 },
    },
  });
}

const jpeg = (w: number, h: number) => solid(w, h).jpeg().toBuffer();

async function inspect(data: Buffer) {
  const { format, width, height, hasProfile, exif, space } =
    await sharp(data).metadata();
  return { format, width, height, hasProfile, exif, space };
}

describe("processImage", () => {
  it("makes 400/800/1600 WebP variants of a large landscape image", async () => {
    const result = await processImage(await jpeg(3000, 2000));

    expect(result.original).toEqual({ width: 3000, height: 2000 });
    expect(result.variants.map((v) => v.width)).toEqual([400, 800, 1600]);
    for (const v of result.variants) {
      const meta = await inspect(v.data);
      expect(meta.format).toBe("webp");
      expect(meta.width).toBe(v.width);
      expect(meta.height).toBe(v.height);
    }
    expect(result.bySize[400].height).toBe(267);
    expect(result.bySize[1600].height).toBe(1067);
  });

  it("handles portrait images", async () => {
    const result = await processImage(await jpeg(1000, 3000));
    expect(result.variants.map((v) => v.width)).toEqual([400, 800, 1000]);
    expect(result.bySize[1600].width).toBe(1000);
    expect(result.bySize[400].height).toBe(1200);
  });

  it("never upscales and stores a small image only once", async () => {
    const result = await processImage(await jpeg(300, 200));
    expect(result.variants).toHaveLength(1);
    expect(result.variants[0]).toMatchObject({ width: 300, height: 200 });
    expect(result.bySize[400]).toBe(result.variants[0]);
    expect(result.bySize[800]).toBe(result.variants[0]);
    expect(result.bySize[1600]).toBe(result.variants[0]);
  });

  it("dedupes capped widths between the larger sizes", async () => {
    const result = await processImage(await jpeg(600, 400));
    expect(result.variants.map((v) => v.width)).toEqual([400, 600]);
    expect(result.bySize[800]).toBe(result.bySize[1600]);
  });

  it("accepts PNG and WebP input", async () => {
    const png = await solid(900, 600).png().toBuffer();
    const webp = await solid(900, 600).webp().toBuffer();
    expect((await processImage(png)).original.width).toBe(900);
    expect((await processImage(webp)).original.width).toBe(900);
  });

  it("accepts AVIF input", async () => {
    const avif = await solid(500, 300).avif().toBuffer();
    expect((await processImage(avif)).original).toEqual({
      width: 500,
      height: 300,
    });
  });

  it("applies EXIF orientation and strips metadata", async () => {
    const rotated = await solid(1200, 800)
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    expect((await sharp(rotated).metadata()).orientation).toBe(6);

    const result = await processImage(rotated);
    expect(result.original).toEqual({ width: 800, height: 1200 });
    expect(result.bySize[400]).toMatchObject({ width: 400, height: 600 });
    for (const v of result.variants) {
      const meta = await inspect(v.data);
      expect(meta.exif).toBeUndefined();
      expect(meta.hasProfile).toBeFalsy();
    }
  });

  it("converts to sRGB", async () => {
    const cmyk = await solid(800, 600).jpeg().toColorspace("cmyk").toBuffer();
    expect((await inspect(cmyk)).space).toBe("cmyk");
    const result = await processImage(cmyk);
    expect((await inspect(result.bySize[400].data)).space).toBe("srgb");
  });

  it("rejects a non-image buffer, whatever it claims to be", async () => {
    await expect(processImage(Buffer.from("not an image"))).rejects.toThrow(
      ImageValidationError,
    );
    await expect(
      processImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")),
    ).rejects.toThrow(ImageValidationError);
  });

  it("rejects an empty buffer", async () => {
    await expect(processImage(Buffer.alloc(0))).rejects.toThrow(
      ImageValidationError,
    );
  });

  it("rejects real images in unsupported formats", async () => {
    const gif = await solid(100, 100).gif().toBuffer();
    await expect(processImage(gif)).rejects.toThrow(/JPEG, PNG, WebP or AVIF/);
  });

  it("rejects a truncated image", async () => {
    const full = await jpeg(2000, 2000);
    await expect(
      processImage(full.subarray(0, Math.floor(full.length / 2))),
    ).rejects.toThrow(ImageValidationError);
  });

  it("rejects input over the byte limit", async () => {
    await expect(
      processImage(Buffer.alloc(MAX_IMAGE_BYTES + 1)),
    ).rejects.toThrow(/larger than/);
  });

  it("rejects absurd dimensions", async () => {
    // Compresses to a tiny file despite the huge canvas.
    const wide = await solid(MAX_IMAGE_DIMENSION + 1, 1).png().toBuffer();
    await expect(processImage(wide)).rejects.toThrow(/dimensions/);
  });
});

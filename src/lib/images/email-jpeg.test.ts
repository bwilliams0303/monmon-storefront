import { afterAll, describe, expect, it, vi } from "vitest";
import { like } from "drizzle-orm";
import sharp from "sharp";
import { createTestDb, databaseUrl, images, products, tag } from "@/lib/catalog/test-db";
import type { Db } from "@/lib/db";
import { loadEmailJpeg, toEmailJpeg } from "./email-jpeg";
import { emailImageUrl, parseEmailImageFile } from "./email-url";

const webp = (width = 400, height = 300, alpha = false) =>
  sharp({
    create: {
      width,
      height,
      channels: alpha ? 4 : 3,
      background: alpha ? { r: 0, g: 0, b: 0, alpha: 0 } : "#cc6633",
    },
  })
    .webp()
    .toBuffer();

describe("email image URLs", () => {
  it("builds an absolute .jpg URL from the image id", () => {
    expect(emailImageUrl(12)).toBe("http://localhost:3000/email-images/12.jpg");
  });

  it.each([
    ["12.jpg", 12],
    ["1.jpg", 1],
    ["2147483647.jpg", 2147483647],
  ])("reads %s", (file, id) => {
    expect(parseEmailImageFile(file)).toBe(id);
  });

  it.each(["12", "12.png", "12.JPG", "0.jpg", "-1.jpg", "01.jpg", "1.5.jpg", "../1.jpg", "1.jpg/x", "2147483648.jpg", "abc.jpg", ""])(
    "rejects %j",
    (file) => {
      expect(parseEmailImageFile(file)).toBeNull();
    },
  );
});

describe("toEmailJpeg", () => {
  it("makes a real JPEG from a WebP", async () => {
    const jpeg = await toEmailJpeg(await webp());
    expect((await sharp(jpeg).metadata()).format).toBe("jpeg");
    expect([...jpeg.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  });

  it("puts a white background behind transparency instead of black", async () => {
    const jpeg = await toEmailJpeg(await webp(40, 40, true));
    const { data } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(240);
    expect(data[1]).toBeGreaterThan(240);
    expect(data[2]).toBeGreaterThan(240);
  });

  it("never enlarges a small picture", async () => {
    const meta = await sharp(await toEmailJpeg(await webp(100, 80))).metadata();
    expect([meta.width, meta.height]).toEqual([100, 80]);
  });

  it("rejects something that is not an image", async () => {
    await expect(toEmailJpeg(Buffer.from("not an image"))).rejects.toThrow();
  });
});

describe.skipIf(!databaseUrl)("loadEmailJpeg (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const slug = `test-emailjpeg-${run}`;

  afterAll(async () => {
    await testDb.delete(products).where(like(products.slug, `${slug}%`));
    await pool.end();
  });

  async function makeImage(url400 = `https://cdn.example.com/${slug}/a-400.webp`) {
    const [product] = await testDb
      .insert(products)
      .values({ slug: `${slug}-${Math.random().toString(36).slice(2, 8)}`, name: "Email JPEG test", status: "active" })
      .returning();
    const [image] = await testDb
      .insert(images)
      .values({ productId: product.id, url400, url800: url400, url1600: url400, width: 400, height: 300 })
      .returning();
    return image;
  }

  it("serves a JPEG for an image in the images table, fetched from its stored URL", async () => {
    const image = await makeImage();
    const fetchImage = vi.fn(async () => new Response(new Uint8Array(await webp()))) as unknown as typeof fetch;

    const result = await loadEmailJpeg(db, `${image.id}.jpg`, fetchImage);

    expect(result.status).toBe(200);
    if (result.status === 200) expect((await sharp(result.body).metadata()).format).toBe("jpeg");
    expect(fetchImage).toHaveBeenCalledTimes(1);
    expect((fetchImage as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe(image.url400);
  });

  it("serves nothing, and fetches nothing, for an id that is not in the images table", async () => {
    const fetchImage = vi.fn() as unknown as typeof fetch;
    expect(await loadEmailJpeg(db, "2000000000.jpg", fetchImage)).toEqual({ status: 404 });
    expect(await loadEmailJpeg(db, "not-an-id.jpg", fetchImage)).toEqual({ status: 404 });
    expect(await loadEmailJpeg(db, "1.webp", fetchImage)).toEqual({ status: 404 });
    expect(fetchImage).not.toHaveBeenCalled();
  });

  it("answers 502 (not a broken image) when the stored file cannot be fetched or decoded", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const image = await makeImage();
    const notFound = vi.fn(async () => new Response("no", { status: 404 })) as unknown as typeof fetch;
    const garbage = vi.fn(async () => new Response("not an image")) as unknown as typeof fetch;
    const down = vi.fn(async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;

    expect(await loadEmailJpeg(db, `${image.id}.jpg`, notFound)).toEqual({ status: 502 });
    expect(await loadEmailJpeg(db, `${image.id}.jpg`, garbage)).toEqual({ status: 502 });
    expect(await loadEmailJpeg(db, `${image.id}.jpg`, down)).toEqual({ status: 502 });
    error.mockRestore();
  });

  it("will not fetch a stored URL that is not http(s)", async () => {
    const image = await makeImage("javascript:alert(1)");
    const fetchImage = vi.fn() as unknown as typeof fetch;
    // A relative-looking value is resolved against the site; a scheme that is not http(s) is refused.
    expect(await loadEmailJpeg(db, `${image.id}.jpg`, fetchImage)).toEqual({ status: 404 });
    expect(fetchImage).not.toHaveBeenCalled();
  });
});

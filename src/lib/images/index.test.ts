import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteProductImage, uploadProductImage } from "./index";
import { ImageValidationError } from "./process";

const mocks = vi.hoisted(() => ({
  uploadVariants: vi.fn(),
  deleteObjects: vi.fn(),
  deleteImageObjects: vi.fn(),
  returning: vi.fn(),
  values: vi.fn(),
  where: vi.fn(),
  deleteWhere: vi.fn(),
}));

vi.mock("./storage", () => ({
  uploadVariants: mocks.uploadVariants,
  deleteObjects: mocks.deleteObjects,
  deleteImageObjects: mocks.deleteImageObjects,
}));

// Just enough of the drizzle query builder for the calls in ./index.
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: () => ({
    insert: () => ({
      values: (v: unknown) => {
        mocks.values(v);
        return { returning: mocks.returning };
      },
    }),
    select: () => ({ from: () => ({ where: mocks.where }) }),
    delete: () => ({ where: mocks.deleteWhere }),
  }),
}));

const uploaded = {
  url400: "https://cdn.example.com/products/5/u-400.webp",
  url800: "https://cdn.example.com/products/5/u-800.webp",
  url1600: "https://cdn.example.com/products/5/u-1600.webp",
  keys: ["products/5/u-400.webp", "products/5/u-800.webp", "products/5/u-1600.webp"],
};

async function photo(width = 2400, height = 1600) {
  return sharp({
    create: { width, height, channels: 3, background: "#336699" },
  })
    .jpeg()
    .toBuffer();
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.uploadVariants.mockResolvedValue(uploaded);
  mocks.deleteObjects.mockResolvedValue(undefined);
  mocks.deleteImageObjects.mockResolvedValue(undefined);
  mocks.deleteWhere.mockResolvedValue(undefined);
  mocks.returning.mockImplementation(async () => [
    { id: 1, ...mocks.values.mock.calls.at(-1)![0] },
  ]);
});

describe("uploadProductImage", () => {
  it("processes, uploads, inserts a row and returns it", async () => {
    const row = await uploadProductImage({
      productId: 5,
      variantId: 9,
      alt: "  Black tee, front  ",
      data: await photo(),
    });

    expect(mocks.uploadVariants).toHaveBeenCalledOnce();
    expect(mocks.uploadVariants.mock.calls[0][0]).toBe(5);
    expect(mocks.values).toHaveBeenCalledWith(
      expect.objectContaining({
        productId: 5,
        variantId: 9,
        alt: "Black tee, front",
        url400: uploaded.url400,
        url800: uploaded.url800,
        url1600: uploaded.url1600,
        // Dimensions of the largest stored variant (1600 wide, not the original).
        width: 1600,
        height: 1067,
      }),
    );
    expect(row.id).toBe(1);
    expect(mocks.deleteObjects).not.toHaveBeenCalled();
  });

  it("deletes the uploaded objects and rethrows if the insert fails", async () => {
    mocks.returning.mockRejectedValue(new Error("fk violation"));

    await expect(
      uploadProductImage({ productId: 5, alt: "", data: await photo() }),
    ).rejects.toThrow("fk violation");
    expect(mocks.deleteObjects).toHaveBeenCalledWith(uploaded.keys);
  });

  it("surfaces the insert error even if cleanup also fails", async () => {
    mocks.returning.mockRejectedValue(new Error("fk violation"));
    mocks.deleteObjects.mockRejectedValue(new Error("s3 down"));

    await expect(
      uploadProductImage({ productId: 5, alt: "", data: await photo() }),
    ).rejects.toThrow("fk violation");
  });

  it("rejects non-image data before touching S3 or the database", async () => {
    await expect(
      uploadProductImage({
        productId: 5,
        alt: "",
        data: Buffer.from("hello"),
      }),
    ).rejects.toThrow(ImageValidationError);
    expect(mocks.uploadVariants).not.toHaveBeenCalled();
    expect(mocks.values).not.toHaveBeenCalled();
  });

  it("validates arguments with Zod", async () => {
    const data = await photo(100, 100);
    for (const bad of [
      { productId: 0, alt: "", data },
      { productId: 1.5, alt: "", data },
      { productId: 1, variantId: -2, alt: "", data },
      { productId: 1, alt: "x".repeat(301), data },
      { productId: 1, alt: "", data: "not a buffer" },
    ]) {
      await expect(
        uploadProductImage(bad as unknown as Parameters<typeof uploadProductImage>[0]),
      ).rejects.toThrow();
    }
    expect(mocks.uploadVariants).not.toHaveBeenCalled();
  });
});

describe("deleteProductImage", () => {
  it("deletes the objects, then the row", async () => {
    const order: string[] = [];
    mocks.where.mockResolvedValue([{ id: 3, ...uploaded }]);
    mocks.deleteImageObjects.mockImplementation(async () => {
      order.push("objects");
    });
    mocks.deleteWhere.mockImplementation(async () => {
      order.push("row");
    });

    expect(await deleteProductImage(3)).toBe(true);
    expect(mocks.deleteImageObjects).toHaveBeenCalledWith([
      uploaded.url400,
      uploaded.url800,
      uploaded.url1600,
    ]);
    expect(order).toEqual(["objects", "row"]);
  });

  it("keeps the row if deleting objects fails", async () => {
    mocks.where.mockResolvedValue([{ id: 3, ...uploaded }]);
    mocks.deleteImageObjects.mockRejectedValue(new Error("s3 down"));

    await expect(deleteProductImage(3)).rejects.toThrow("s3 down");
    expect(mocks.deleteWhere).not.toHaveBeenCalled();
  });

  it("returns false for an unknown image", async () => {
    mocks.where.mockResolvedValue([]);
    expect(await deleteProductImage(99)).toBe(false);
    expect(mocks.deleteImageObjects).not.toHaveBeenCalled();
  });

  it("validates the id", async () => {
    await expect(deleteProductImage(0)).rejects.toThrow();
  });
});

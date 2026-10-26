import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdmin = vi.fn();
vi.mock("@/lib/auth/dal", () => ({ requireAdmin: () => requireAdmin() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// A db whose only query is "find the product" (select().from().where()).
const productRows = vi.fn();
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/schema")>()),
  getDb: () => ({ select: () => ({ from: () => ({ where: () => productRows() }) }) }),
}));

const uploadProductImage = vi.fn();
vi.mock("@/lib/images", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/images")>()),
  uploadProductImage: (input: unknown) => uploadProductImage(input),
  deleteProductImage: vi.fn(),
}));
vi.mock("./images", () => ({
  colorToVariantId: vi.fn(async () => null),
  moveImage: vi.fn(),
  updateImageDetails: vi.fn(),
}));

import { ImageValidationError } from "@/lib/images";
import { uploadImageAction } from "./image-actions";
import { MAX_UPLOAD_FILE_BYTES, tooLargeMessage } from "./upload-limits";

function upload(file: File | undefined, extra: Record<string, string> = {}) {
  const form = new FormData();
  form.set("productId", "7");
  form.set("alt", "Soft Tee, front view");
  form.set("color", "");
  for (const [key, value] of Object.entries(extra)) form.set(key, value);
  if (file) form.set("file", file);
  return uploadImageAction(form);
}

beforeEach(() => {
  vi.clearAllMocks();
  requireAdmin.mockResolvedValue({ email: "owner@example.com" });
  productRows.mockResolvedValue([{ name: "Soft Tee" }]);
});

describe("uploadImageAction", () => {
  it("rejects a file over the upload limit before reading it, with a friendly message", async () => {
    const big = new File([new Uint8Array(MAX_UPLOAD_FILE_BYTES + 1)], "huge.jpg", { type: "image/jpeg" });
    const arrayBuffer = vi.spyOn(big, "arrayBuffer");
    const result = await upload(big);
    expect(result.status).toBe("error");
    expect(result.message).toBe(tooLargeMessage("huge.jpg"));
    expect(result.message).toMatch(/too large even after resizing/);
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(uploadProductImage).not.toHaveBeenCalled();
  });

  it("rejects a file that isn't an image type", async () => {
    const result = await upload(new File(["hello"], "notes.pdf", { type: "application/pdf" }));
    expect(result.status).toBe("error");
    expect(result.message).toMatch(/isn't a photo/);
    expect(uploadProductImage).not.toHaveBeenCalled();
  });

  it("rejects a missing or empty file", async () => {
    expect((await upload(undefined)).status).toBe("error");
    expect((await upload(new File([], "empty.png", { type: "image/png" }))).status).toBe("error");
    expect(uploadProductImage).not.toHaveBeenCalled();
  });

  it("turns a content check failure (not really an image) into a friendly message", async () => {
    uploadProductImage.mockRejectedValue(new ImageValidationError("File is not a valid image"));
    const result = await upload(new File(["not an image"], "fake.png", { type: "image/png" }));
    expect(result.status).toBe("error");
    expect(result.message).toContain("fake.png");
    expect(result.message).toContain("File is not a valid image");
    expect(result.message).toMatch(/JPEG, PNG, WebP or AVIF/);
  });

  it("uploads a good photo with the description it was given", async () => {
    uploadProductImage.mockResolvedValue({ id: 1 });
    const result = await upload(new File(["x"], "front.jpg", { type: "image/jpeg" }));
    expect(result.status).toBe("success");
    expect(uploadProductImage).toHaveBeenCalledWith(
      expect.objectContaining({ productId: 7, alt: "Soft Tee, front view", variantId: undefined }),
    );
  });

  it("requires a description of the photo", async () => {
    const result = await upload(new File(["x"], "front.jpg", { type: "image/jpeg" }), { alt: "   " });
    expect(result.status).toBe("error");
    expect(result.fieldErrors?.alt).toMatch(/Describe the photo/);
    expect(uploadProductImage).not.toHaveBeenCalled();
  });

  it("rejects a bad product id", async () => {
    const result = await upload(new File(["x"], "a.jpg", { type: "image/jpeg" }), { productId: "abc" });
    expect(result.status).toBe("error");
    expect(uploadProductImage).not.toHaveBeenCalled();
  });
});

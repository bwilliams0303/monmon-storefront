import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdmin = vi.fn();
vi.mock("@/lib/auth/dal", () => ({ requireAdmin: () => requireAdmin() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const productRows = vi.fn();
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/schema")>()),
  getDb: () => ({ select: () => ({ from: () => ({ where: () => productRows() }) }) }),
}));
vi.mock("./images", () => ({ colorToVariantId: vi.fn(async (_db, _id, color: string) => (color === "Nope" ? undefined : null)) }));

const service = {
  startVideoUpload: vi.fn(),
  finishVideoUpload: vi.fn(),
  checkVideoUploads: vi.fn(),
  removeVideoUpload: vi.fn(),
};
vi.mock("@/lib/videos/service", () => ({
  startVideoUpload: (i: unknown) => service.startVideoUpload(i),
  finishVideoUpload: (i: unknown) => service.finishVideoUpload(i),
  checkVideoUploads: (i: unknown) => service.checkVideoUploads(i),
  removeVideoUpload: (i: unknown) => service.removeVideoUpload(i),
}));
vi.mock("./action-utils", () => ({ refreshProduct: vi.fn() }));

import {
  checkVideoUploadsAction,
  finishVideoUploadAction,
  removeVideoUploadAction,
  startVideoUploadAction,
} from "./video-actions";
import { MAX_VIDEO_SOURCE_BYTES, videoTooLargeMessage } from "@/lib/videos/limits";

const valid = {
  productId: 7,
  alt: "Soft Tee, twirl",
  color: "",
  fileName: "twirl.mov",
  size: 20 * 1024 * 1024,
  contentType: "video/quicktime",
};

beforeEach(() => {
  vi.clearAllMocks();
  requireAdmin.mockResolvedValue({ email: "owner@example.com" });
  productRows.mockResolvedValue([{ id: 7 }]);
  service.startVideoUpload.mockResolvedValue({ uploadId: 5, url: "https://s3.example/put" });
});

describe("startVideoUploadAction", () => {
  it("returns an upload id and address for a good request", async () => {
    const result = await startVideoUploadAction(valid);
    expect(result).toMatchObject({ status: "success", uploadId: 5, url: "https://s3.example/put" });
    expect(service.startVideoUpload).toHaveBeenCalledWith({
      productId: 7,
      variantId: null,
      alt: "Soft Tee, twirl",
      fileName: "twirl.mov",
      contentType: "video/quicktime",
    });
  });

  it("checks the admin first and does nothing for a non-admin", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(startVideoUploadAction(valid)).rejects.toThrow("NEXT_REDIRECT");
    expect(service.startVideoUpload).not.toHaveBeenCalled();
  });

  it("refuses files that aren't videos", async () => {
    const result = await startVideoUploadAction({ ...valid, fileName: "x.pdf", contentType: "application/pdf" });
    expect(result.status).toBe("error");
    expect(result.message).toMatch(/isn't a video/);
    expect(service.startVideoUpload).not.toHaveBeenCalled();
  });

  it("refuses a video over the size limit, and an empty one", async () => {
    const big = await startVideoUploadAction({ ...valid, size: MAX_VIDEO_SOURCE_BYTES + 1 });
    expect(big.message).toBe(videoTooLargeMessage("twirl.mov"));
    expect((await startVideoUploadAction({ ...valid, size: 0 })).status).toBe("error");
    expect(service.startVideoUpload).not.toHaveBeenCalled();
  });

  it("refuses bad input: missing description, junk ids, wrong shapes", async () => {
    expect((await startVideoUploadAction({ ...valid, alt: "  " })).fieldErrors).toHaveProperty("alt");
    expect((await startVideoUploadAction({ ...valid, productId: "abc" })).status).toBe("error");
    expect((await startVideoUploadAction({ ...valid, size: "1" })).status).toBe("error");
    expect((await startVideoUploadAction(null)).status).toBe("error");
    expect(service.startVideoUpload).not.toHaveBeenCalled();
  });

  it("refuses a missing product and an unknown color", async () => {
    productRows.mockResolvedValue([]);
    expect((await startVideoUploadAction(valid)).message).toMatch(/no longer exists/);
    productRows.mockResolvedValue([{ id: 7 }]);
    expect((await startVideoUploadAction({ ...valid, color: "Nope" })).message).toMatch(/isn't one of/);
    expect(service.startVideoUpload).not.toHaveBeenCalled();
  });
});

describe("finishVideoUploadAction", () => {
  it("starts processing and passes a failure message on", async () => {
    service.finishVideoUpload.mockResolvedValueOnce({ ok: true, productId: 7 });
    expect((await finishVideoUploadAction(5)).status).toBe("success");
    service.finishVideoUpload.mockResolvedValueOnce({ ok: false, message: "The upload didn't finish." });
    expect(await finishVideoUploadAction(5)).toMatchObject({ status: "error", message: "The upload didn't finish." });
  });

  it("ignores a junk id, and requires an admin", async () => {
    expect((await finishVideoUploadAction("x")).status).toBe("error");
    expect(service.finishVideoUpload).not.toHaveBeenCalled();
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(finishVideoUploadAction(5)).rejects.toThrow();
  });
});

describe("checkVideoUploadsAction", () => {
  it("reports whether anything changed", async () => {
    service.checkVideoUploads.mockResolvedValue({ productId: 7, changed: true });
    expect(await checkVideoUploadsAction(7)).toMatchObject({ status: "success", changed: true });
    expect((await checkVideoUploadsAction("x")).status).toBe("error");
  });

  it("turns an unexpected failure into a friendly message", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    service.checkVideoUploads.mockRejectedValue(new Error("boom"));
    expect((await checkVideoUploadsAction(7)).status).toBe("error");
  });

  it("requires an admin", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(checkVideoUploadsAction(7)).rejects.toThrow();
    expect(service.checkVideoUploads).not.toHaveBeenCalled();
  });
});

describe("removeVideoUploadAction", () => {
  const form = (id: string) => {
    const f = new FormData();
    f.set("uploadId", id);
    return f;
  };

  it("removes an upload", async () => {
    service.removeVideoUpload.mockResolvedValue(7);
    expect((await removeVideoUploadAction({ status: "idle", message: "" }, form("5"))).status).toBe("success");
    expect(service.removeVideoUpload).toHaveBeenCalledWith(5);
  });

  it("copes with a missing upload or junk id, and requires an admin", async () => {
    service.removeVideoUpload.mockResolvedValue(undefined);
    expect((await removeVideoUploadAction({ status: "idle", message: "" }, form("5"))).status).toBe("error");
    expect((await removeVideoUploadAction({ status: "idle", message: "" }, form("abc"))).status).toBe("error");
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(removeVideoUploadAction({ status: "idle", message: "" }, form("5"))).rejects.toThrow();
  });
});

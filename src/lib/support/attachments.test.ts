import { describe, expect, it } from "vitest";
import { chosenFiles, detectPhotoType, safeFilename, validateAttachments } from "./attachments";
import { MAX_PHOTO_BYTES } from "./constants";

const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const WEBP = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50];

function file(bytes: number[], name = "photo.jpg", type = "image/jpeg", padTo = 0): File {
  const content = new Uint8Array(Math.max(bytes.length, padTo));
  content.set(bytes);
  return new File([content], name, { type });
}

describe("detectPhotoType", () => {
  it("reads the real type from the first bytes, whatever the file claims", () => {
    expect(detectPhotoType(Uint8Array.from(JPEG))).toBe("image/jpeg");
    expect(detectPhotoType(Uint8Array.from(PNG))).toBe("image/png");
    expect(detectPhotoType(Uint8Array.from(WEBP))).toBe("image/webp");
  });

  it("rejects everything else", () => {
    expect(detectPhotoType(Uint8Array.from([0x47, 0x49, 0x46, 0x38]))).toBeNull(); // GIF
    expect(detectPhotoType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(detectPhotoType(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45]))).toBeNull(); // WAV
    expect(detectPhotoType(new Uint8Array(0))).toBeNull();
  });
});

describe("safeFilename", () => {
  it("keeps only the basename and safe characters, and forces the extension to the detected type", () => {
    expect(safeFilename("../../etc/passwd.exe", "image/jpeg", 0)).toBe("passwd.jpg");
    expect(safeFilename("C:\\Users\\me\\My Photo (1).HEIC", "image/png", 0)).toBe("My_Photo_1.png");
    expect(safeFilename('evil"\r\nname.png', "image/webp", 0)).toBe("evil_name.webp");
  });

  it("falls back to a generic name and caps the length at 80 characters", () => {
    expect(safeFilename("....", "image/jpeg", 1)).toBe("photo-2.jpg");
    expect(safeFilename(`${"a".repeat(200)}.png`, "image/png", 0)).toHaveLength(80);
  });
});

describe("validateAttachments", () => {
  it("accepts nothing, or up to three real photos", async () => {
    expect(await validateAttachments([])).toEqual({ ok: true, attachments: [] });
    const result = await validateAttachments([file(JPEG), file(PNG, "a.png", "image/png"), file(WEBP, "b.webp", "image/webp")]);
    expect(result.ok && result.attachments.map((a) => a.contentType)).toEqual(["image/jpeg", "image/png", "image/webp"]);
  });

  it("ignores the declared MIME type", async () => {
    const result = await validateAttachments([file(PNG, "x.jpg", "image/jpeg")]);
    expect(result.ok && result.attachments[0]).toMatchObject({ contentType: "image/png", filename: "x.png" });
    expect((await validateAttachments([file([1, 2, 3, 4], "x.png", "image/png")])).ok).toBe(false);
  });

  it("refuses more than three photos", async () => {
    const result = await validateAttachments([file(JPEG), file(JPEG), file(JPEG), file(JPEG)]);
    expect(result).toEqual({ ok: false, message: "You can attach at most 3 photos." });
  });

  it("refuses a photo of 4 MB or more", async () => {
    const result = await validateAttachments([file(JPEG, "big.jpg", "image/jpeg", MAX_PHOTO_BYTES)]);
    expect(result.ok).toBe(false);
  });

  it("refuses photos that are too large together", async () => {
    const big = () => file(JPEG, "p.jpg", "image/jpeg", 2 * 1024 * 1024);
    const result = await validateAttachments([big(), big(), big()]);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining("too large together") });
  });

  it("gives duplicate names distinct names", async () => {
    const result = await validateAttachments([file(JPEG, "a.jpg"), file(JPEG, "a.jpg")]);
    expect(result.ok && new Set(result.attachments.map((a) => a.filename)).size).toBe(2);
  });
});

describe("chosenFiles", () => {
  it("drops strings and the empty file an untouched file input submits", () => {
    const empty = new File([], "", { type: "application/octet-stream" });
    expect(chosenFiles(["text", empty, file(JPEG)])).toHaveLength(1);
  });
});

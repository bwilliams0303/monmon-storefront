import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_FILE_BYTES, UPLOAD_BODY_LIMIT } from "./upload-limits";

const MB = 1024 * 1024;

describe("upload limits", () => {
  it("let the largest allowed photo, plus multipart overhead and Lambda's base64, fit under 6 MB", () => {
    const overhead = 100 * 1024;
    expect(((MAX_UPLOAD_FILE_BYTES + overhead) * 4) / 3).toBeLessThan(6 * MB);
  });

  it("set a body limit that admits the largest allowed photo", () => {
    expect(Number.parseFloat(UPLOAD_BODY_LIMIT) * MB).toBeGreaterThan(MAX_UPLOAD_FILE_BYTES);
  });
});

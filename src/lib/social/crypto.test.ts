import { describe, expect, it } from "vitest";
import { decryptToken, encryptToken, hashSeed } from "./crypto";

const SECRET = "crypto-test-secret-".padEnd(40, "x");

describe("token encryption", () => {
  it("round-trips, and never stores the token as plain text", () => {
    const stored = encryptToken("IGAAsecret-token-123", SECRET);
    expect(stored).not.toContain("IGAAsecret");
    expect(Buffer.from(stored, "base64").toString("latin1")).not.toContain("IGAAsecret");
    expect(decryptToken(stored, SECRET)).toBe("IGAAsecret-token-123");
  });

  it("uses a fresh iv every time", () => {
    expect(encryptToken("same", SECRET)).not.toBe(encryptToken("same", SECRET));
  });

  it("stores iv (12) + tag (16) + ciphertext", () => {
    expect(Buffer.from(encryptToken("abc", SECRET), "base64")).toHaveLength(12 + 16 + 3);
  });

  it("refuses a wrong secret, a changed byte and junk, with an error that holds no token", () => {
    const stored = encryptToken("IGAAsecret-token-123", SECRET);
    const tampered = Buffer.from(stored, "base64");
    tampered[tampered.length - 1] ^= 1;
    for (const bad of [
      () => decryptToken(stored, `${SECRET}!`),
      () => decryptToken(tampered.toString("base64"), SECRET),
      () => decryptToken("abc", SECRET),
    ]) {
      expect(bad).toThrow(/stored Instagram token/);
      try {
        bad();
      } catch (error) {
        expect((error as Error).message).not.toContain("IGAAsecret");
      }
    }
  });

  it("hashes the seed with SHA-256", () => {
    expect(hashSeed("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

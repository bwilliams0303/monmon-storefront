import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import type { ProcessedImage, ProcessedVariant } from "./process";
import {
  deleteImageObjects,
  deleteObjects,
  imageKey,
  keyFromUrl,
  publicUrl,
  resetS3Client,
  uploadVariants,
} from "./storage";

const s3 = vi.hoisted(() => ({
  configs: [] as unknown[],
  send: vi.fn(),
}));

vi.mock("@aws-sdk/client-s3", () => {
  class S3Client {
    constructor(config: unknown) {
      s3.configs.push(config);
    }
    send = s3.send;
  }
  class PutObjectCommand {
    readonly kind = "put";
    constructor(readonly input: Record<string, unknown>) {}
  }
  class DeleteObjectsCommand {
    readonly kind = "delete";
    constructor(readonly input: Record<string, unknown>) {}
  }
  return { S3Client, PutObjectCommand, DeleteObjectsCommand };
});

const baseEnv = {
  DATABASE_URL: "postgres://user:pass@localhost:5432/monmon",
  STRIPE_SECRET_KEY: "sk_test_abc123",
  STRIPE_WEBHOOK_SECRET: "whsec_abc123",
  AWS_REGION: "us-west-2",
  IMAGES_BUCKET: "monmon-images",
  IMAGES_CDN_URL: "https://cdn.example.com",
  SES_FROM_EMAIL: "shop@example.com",
  COGNITO_USER_POOL_ID: "us-west-2_abc123",
  COGNITO_CLIENT_ID: "client123",
  COGNITO_DOMAIN: "monmon.auth.us-west-2.amazoncognito.com",
  ADMIN_EMAILS: "owner@example.com",
  PASSWORD_RESET_SECRET: "test-password-reset-secret-0123456789",
  SHIPPO_API_TOKEN: "shippo_test_abc123",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
};

function variant(width: number): ProcessedVariant {
  return { width, height: width / 2, data: Buffer.from(`w${width}`) };
}

function processed(widths: number[]): ProcessedImage {
  const variants = widths.map(variant);
  const pick = (target: number) =>
    variants.find((v) => v.width === Math.min(target, widths.at(-1)!))!;
  return {
    original: { width: widths.at(-1)!, height: 1 },
    variants,
    bySize: { 400: pick(400), 800: pick(800), 1600: pick(1600) },
  };
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

beforeEach(() => {
  for (const [key, value] of Object.entries(baseEnv)) {
    vi.stubEnv(key, value);
  }
  delete process.env.S3_ENDPOINT;
  resetEnvCache();
  resetS3Client();
  s3.configs.length = 0;
  s3.send.mockReset();
  s3.send.mockResolvedValue({});
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCache();
});

describe("urls and keys", () => {
  it("builds keys under products/{productId}/", () => {
    expect(imageKey(7, "abc", 800)).toBe("products/7/abc-800.webp");
  });

  it("builds public URLs from IMAGES_CDN_URL, tolerating a trailing slash", () => {
    expect(publicUrl("products/7/a-400.webp")).toBe(
      "https://cdn.example.com/products/7/a-400.webp",
    );
    vi.stubEnv("IMAGES_CDN_URL", "http://localhost:9090/monmon-images/");
    resetEnvCache();
    expect(publicUrl("products/7/a-400.webp")).toBe(
      "http://localhost:9090/monmon-images/products/7/a-400.webp",
    );
  });

  it("maps URLs back to keys and rejects foreign URLs", () => {
    expect(keyFromUrl("https://cdn.example.com/products/7/a-400.webp")).toBe(
      "products/7/a-400.webp",
    );
    expect(() => keyFromUrl("https://evil.example.com/x.webp")).toThrow();
  });
});

describe("uploadVariants", () => {
  it("uploads each size with WebP content type and immutable caching", async () => {
    const result = await uploadVariants(42, processed([400, 800, 1600]));

    expect(s3.send).toHaveBeenCalledTimes(3);
    const inputs = s3.send.mock.calls.map(([cmd]) => cmd.input);
    for (const input of inputs) {
      expect(input).toMatchObject({
        Bucket: "monmon-images",
        ContentType: "image/webp",
        CacheControl: "public, max-age=31536000, immutable",
      });
    }
    const keys = inputs.map((i) => i.Key as string).sort();
    expect(keys[0]).toMatch(new RegExp(`^products/42/${UUID}-1600\\.webp$`));
    expect(keys[1]).toMatch(new RegExp(`^products/42/${UUID}-400\\.webp$`));
    expect(keys[2]).toMatch(new RegExp(`^products/42/${UUID}-800\\.webp$`));
    expect(inputs.find((i) => String(i.Key).endsWith("-800.webp"))?.Body).toEqual(
      Buffer.from("w800"),
    );

    const base = result.keys[0].replace(/-400\.webp$/, "");
    expect(result.url400).toBe(`https://cdn.example.com/${base}-400.webp`);
    expect(result.url800).toBe(`https://cdn.example.com/${base}-800.webp`);
    expect(result.url1600).toBe(`https://cdn.example.com/${base}-1600.webp`);
    expect(result.keys).toHaveLength(3);
  });

  it("uploads a single object when all sizes share one variant", async () => {
    const result = await uploadVariants(1, processed([300]));
    expect(s3.send).toHaveBeenCalledTimes(1);
    expect(result.url400).toBe(result.url800);
    expect(result.url800).toBe(result.url1600);
    expect(result.url400).toMatch(/-300\.webp$/);
    expect(result.keys).toHaveLength(1);
  });

  it("uses a different random id per upload", async () => {
    const a = await uploadVariants(1, processed([300]));
    const b = await uploadVariants(1, processed([300]));
    expect(a.url400).not.toBe(b.url400);
  });

  it("removes already-written objects and rethrows if an upload fails", async () => {
    s3.send.mockImplementation(async (cmd: { kind: string; input: { Key?: string } }) => {
      if (cmd.kind === "put" && cmd.input.Key?.endsWith("-800.webp")) {
        throw new Error("boom");
      }
      return {};
    });

    await expect(uploadVariants(1, processed([400, 800, 1600]))).rejects.toThrow(
      "boom",
    );
    const deletes = s3.send.mock.calls
      .map(([cmd]) => cmd)
      .filter((cmd) => cmd.kind === "delete");
    expect(deletes).toHaveLength(1);
    expect(deletes[0].input.Delete.Objects).toHaveLength(3);
  });
});

describe("S3 client configuration", () => {
  it("uses plain AWS settings by default", async () => {
    await deleteObjects(["a"]);
    expect(s3.configs).toEqual([{ region: "us-west-2" }]);
  });

  it("uses the endpoint with path-style addressing when S3_ENDPOINT is set", async () => {
    vi.stubEnv("S3_ENDPOINT", "http://localhost:9090");
    resetEnvCache();
    await deleteObjects(["a"]);
    expect(s3.configs).toEqual([
      {
        region: "us-west-2",
        endpoint: "http://localhost:9090",
        forcePathStyle: true,
      },
    ]);
  });

  it("reuses one client", async () => {
    await deleteObjects(["a"]);
    await deleteObjects(["b"]);
    expect(s3.configs).toHaveLength(1);
  });
});

describe("deleting", () => {
  it("deletes distinct keys in the images bucket", async () => {
    await deleteObjects(["a", "b", "a"]);
    expect(s3.send).toHaveBeenCalledTimes(1);
    expect(s3.send.mock.calls[0][0].input).toEqual({
      Bucket: "monmon-images",
      Delete: { Objects: [{ Key: "a" }, { Key: "b" }], Quiet: true },
    });
  });

  it("does nothing for no keys", async () => {
    await deleteObjects([]);
    expect(s3.send).not.toHaveBeenCalled();
  });

  it("deletes the objects behind stored URLs", async () => {
    const url = "https://cdn.example.com/products/1/x-300.webp";
    await deleteImageObjects([url, url, url]);
    expect(s3.send.mock.calls[0][0].input.Delete.Objects).toEqual([
      { Key: "products/1/x-300.webp" },
    ]);
  });

  it("throws when S3 reports per-object errors", async () => {
    s3.send.mockResolvedValue({
      Errors: [{ Key: "a", Message: "Access Denied" }],
    });
    await expect(deleteObjects(["a"])).rejects.toThrow(/Access Denied/);
  });
});

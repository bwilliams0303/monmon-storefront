import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// infra/*.ts needs SST's globals, so it cannot run here. These tests read the source instead and
// fail if someone weakens an HTTPS setting.
const dir = __dirname;
const files = readdirSync(dir)
  .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
  .map((name) => ({ name, source: readFileSync(join(dir, name), "utf8") }));

/** Source with // comments removed, so prose cannot match. */
function code(source: string): string {
  return source.replace(/^\s*\/\/.*$/gm, "");
}

describe("infra HTTPS", () => {
  it("never turns off the S3 HTTPS-only bucket policy", () => {
    for (const { name, source } of files) {
      expect(code(source), name).not.toMatch(/enforceHttps:\s*false/);
    }
  });

  it("declares enforceHttps: true on every bucket", () => {
    for (const { name, source } of files) {
      const buckets = code(source).match(/new sst\.aws\.Bucket\(/g)?.length ?? 0;
      const enforced = code(source).match(/enforceHttps:\s*true/g)?.length ?? 0;
      expect(enforced, `${name}: ${buckets} bucket(s)`).toBeGreaterThanOrEqual(buckets);
    }
  });

  it("makes no bucket public", () => {
    for (const { name, source } of files) {
      expect(code(source), name).not.toMatch(/access:\s*"public"/);
    }
  });

  it("never allows plain http to CloudFront or from it", () => {
    for (const { name, source } of files) {
      expect(code(source), name).not.toMatch(/allow-all|http-only|minimumProtocolVersion:\s*"TLSv1(\.0|\.1)?(_|")/);
    }
  });

  it("uses http:// only for the localhost sign-in callback", () => {
    for (const { name, source } of files) {
      const urls = code(source).match(/http:\/\/[^\s"'`)]+/g) ?? [];
      for (const url of urls) expect(url, name).toMatch(/^http:\/\/localhost:\d+\//);
    }
  });

  it("builds the site URL from https", () => {
    const domain = files.find((file) => file.name === "domain.ts")!.source;
    expect(domain).toMatch(/export const siteUrl = `https:\/\//);
  });
});

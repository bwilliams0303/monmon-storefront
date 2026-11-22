import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The production build must use webpack. Turbopack names the sharp external "sharp-<hash>" and
// emits an alias that the Lambda bundle does not include, so every product photo upload failed
// with "Cannot find package 'sharp-20c6a5da84e2135f'" (2026-11-22). Webpack imports plain "sharp".
describe("build script", () => {
  it("builds with webpack so sharp resolves inside the Lambda bundle", () => {
    const pkg = JSON.parse(
      readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts.build).toBe("next build --webpack");
  });

  it("traces sharp into every route, since the webpack build's dynamic import hides it", () => {
    const config = readFileSync(
      fileURLToPath(new URL("../next.config.ts", import.meta.url)),
      "utf8",
    );
    expect(config).toContain('"./node_modules/sharp/**/*"');
    expect(config).toContain('"./node_modules/@img/**/*"');
  });
});

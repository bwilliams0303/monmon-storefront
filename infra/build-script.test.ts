import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import openNextConfig from "../open-next.config";

const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
) as { scripts: Record<string, string>; dependencies: Record<string, string> };

// Product photo uploads failed on Lambda until both of these held (2026-11-22).
// 1. Webpack build: Turbopack imports sharp as "sharp-<hash>", which the bundle cannot resolve.
// 2. open-next.config.ts installs sharp: nothing else puts it in the server function.
describe("build script", () => {
  it("builds with webpack so sharp resolves inside the Lambda bundle", () => {
    expect(pkg.scripts.build).toBe("next build --webpack");
  });

  // OpenNext strips sharp from the server function and SST's `server.install` does nothing for a
  // pre-built bundle, so this config is the only thing that puts sharp on the Lambda.
  it("has OpenNext install sharp for Linux x86_64 into the server function", () => {
    expect(openNextConfig.default.install).toEqual({
      packages: [`sharp@${pkg.dependencies.sharp}`],
      arch: "x64",
      additionalArgs: "--cpu=x64 --libc=glibc",
    });
    const web = readFileSync(fileURLToPath(new URL("./web.ts", import.meta.url)), "utf8");
    // If the server function ever moves to arm64, the install above must move with it.
    expect(web).not.toMatch(/architecture:/);
  });
});

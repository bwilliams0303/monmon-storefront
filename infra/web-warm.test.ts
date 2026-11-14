import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const webSource = readFileSync(new URL("./web.ts", import.meta.url), "utf8");

describe("web server warming", () => {
  it("keeps one instance warm on production and none on any other stage", () => {
    expect(webSource).toMatch(/warm:\s*\$app\.stage === "production" \? 1 : 0,/);
  });
});

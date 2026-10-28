import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SHIP_FROM } from "./shipping/config";
import { CONTACT_PATH, contactPath, contactUrl } from "./site";

// The owner's rule: no support email address is published anywhere. Every customer message starts
// at the contact form so bots cannot scrape an address.

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("no published contact address", () => {
  const files = [
    ...sourceFiles(join(process.cwd(), "src/app")),
    ...sourceFiles(join(process.cwd(), "src/components")),
    join(process.cwd(), "src/lib/email/templates.ts"),
    join(process.cwd(), "src/lib/email/returns.ts"),
    join(process.cwd(), "src/lib/email/layout.ts"),
  ];

  it("scans a real set of files", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it("has no mailto: link in the pages, components or customer emails", () => {
    const offenders = files.filter((file) => /mailto:/i.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("no business address on the site or in customer emails", () => {
  // The street address is only for Shippo labels (SHIP_FROM). Built from SHIP_FROM so it follows changes.
  const needles = [SHIP_FROM.street1, SHIP_FROM.zip];
  const files = [
    ...sourceFiles(join(process.cwd(), "src/app")),
    ...sourceFiles(join(process.cwd(), "src/components")),
    ...sourceFiles(join(process.cwd(), "src/lib/email")),
    ...sourceFiles(join(process.cwd(), "src/lib/fulfillment")),
  ];

  it("never mentions the ship-from street or zip in pages, components, emails or packing slips", () => {
    const offenders = files.filter((file) => {
      const text = readFileSync(file, "utf8");
      return needles.some((needle) => text.includes(needle));
    });
    expect(offenders).toEqual([]);
  });

  it("does not import SHIP_FROM outside the shipping code", () => {
    const offenders = files.filter((file) => /\bSHIP_FROM\b/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("contact links", () => {
  it("builds in-site paths and absolute URLs, URL-encoded", () => {
    expect(CONTACT_PATH).toBe("/contact");
    expect(contactPath()).toBe("/contact");
    expect(contactPath({ topic: "returns", order: "MM-12" })).toBe("/contact?topic=returns&order=MM-12");
    expect(contactPath({ order: "MM 1&2" })).toBe("/contact?order=MM+1%262");
    expect(contactUrl({ order: "MM-12" })).toBe("http://localhost:3000/contact?order=MM-12");
  });
});

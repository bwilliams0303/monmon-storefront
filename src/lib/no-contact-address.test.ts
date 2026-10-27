import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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

describe("contact links", () => {
  it("builds in-site paths and absolute URLs, URL-encoded", () => {
    expect(CONTACT_PATH).toBe("/contact");
    expect(contactPath()).toBe("/contact");
    expect(contactPath({ topic: "returns", order: "MM-12" })).toBe("/contact?topic=returns&order=MM-12");
    expect(contactPath({ order: "MM 1&2" })).toBe("/contact?order=MM+1%262");
    expect(contactUrl({ order: "MM-12" })).toBe("http://localhost:3000/contact?order=MM-12");
  });
});

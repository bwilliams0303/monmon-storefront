import { describe, expect, it } from "vitest";
import { AUDIENCE_CONTENT } from "./catalog/audience-content";
import { DETAILS_COPY } from "./details-content";
import { SITE_DESCRIPTION } from "./site";

/** Every string in a (nested) copy object. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

// Style guide v4: never "luxury", "luxe" or "premium"; fabric copy says how it feels and nothing
// medical, temperature, or environmental (US FTC rules for bamboo-derived viscose).
const BANNED: [string, RegExp][] = [
  ["luxury", /\bluxur/i],
  ["luxe", /\bluxe\b/i],
  ["premium", /\bpremium/i],
  ["cooling", /\bcool/i],
  ["temperature", /\btemperature/i],
  ["warm", /\bwarm/i],
  ["wicking", /\bwick/i],
  ["heat", /\bheat/i],
  ["hypoallergenic", /hypoallergenic|allerg/i],
  ["antibacterial", /antibacterial|antimicrobial|odou?r/i],
  ["eco", /\beco\b|eco-|sustainab|\bgreen\b|biodegrad|renewable/i],
  ["natural", /\bnatural|organic/i],
  ["bamboo fabric", /bamboo fab|made of bamboo|bamboo (sheets|pajamas|pyjamas)/i],
  // The fiber content is the one number we were given (owner, 2026-11-20); any other digit is invented.
  ["a number we weren't given", /\d/],
  ["exclamation", /!/],
  ["location", /\b(utah|orem)\b/i],
];

const FIBER_CONTENT = "95% viscose from bamboo, 5% spandex";

const copy: [string, string[]][] = [
  ["the /details page", strings(DETAILS_COPY)],
  ["the site description", [SITE_DESCRIPTION]],
  ["the Fit & fabric panel", strings(AUDIENCE_CONTENT)],
];

describe("customer-facing fabric copy follows the style guide", () => {
  for (const [where, lines] of copy) {
    for (const [name, pattern] of BANNED) {
      it(`${where} has no "${name}" wording`, () => {
        expect(lines.filter((line) => pattern.test(line.replace(FIBER_CONTENT, "")))).toEqual([]);
      });
    }
  }
});

describe("/details content", () => {
  it("names the fabric as viscose from bamboo", () => {
    expect(DETAILS_COPY.fabric.heading).toBe("Viscose from bamboo");
    expect(strings(DETAILS_COPY).join(" ")).not.toMatch(/bamboo fabric/i);
  });

  it("compares viscose from bamboo with cotton and synthetics on the same rows", () => {
    const { columns, rows } = DETAILS_COPY.fabric.compare;
    expect(columns.map((c) => c.name)).toEqual(["Viscose from bamboo", "Cotton", "Synthetics"]);
    for (const column of columns) expect(column.values).toHaveLength(rows.length);
  });

  it("never mentions the dog bandana", () => {
    expect(strings(DETAILS_COPY).join(" ")).not.toMatch(/bandana/i);
  });

  it("makes a flame-resistance claim only about kids' sets, never baby, adults or dog", () => {
    const flame = strings(DETAILS_COPY).filter((line) => /flame/i.test(line));
    expect(flame).toEqual([DETAILS_COPY.romper.kids]);
    expect(DETAILS_COPY.romper.kids).toMatch(/^Kids' sets/);
    expect(DETAILS_COPY.romper.fit).not.toMatch(/flame/i);
  });

  it("flame wording in the Fit & fabric panel: kids yes, baby not resistant, adults and dog none", () => {
    expect(AUDIENCE_CONTENT.kids.safety).toMatch(/^Flame resistant\./);
    expect(AUDIENCE_CONTENT.kids.fitStyle).toBe("Relaxed through the body");
    expect(AUDIENCE_CONTENT.baby.safety).toMatch(/Not flame resistant\./);
    expect(AUDIENCE_CONTENT.baby.fitStyle).toBe("Snug fit");
    for (const slug of ["women", "men", "dog"] as const) {
      expect(JSON.stringify(AUDIENCE_CONTENT[slug])).not.toMatch(/flame/i);
    }
  });
});

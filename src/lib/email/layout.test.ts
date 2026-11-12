import { describe, expect, it } from "vitest";
import { readColorTokens } from "@/lib/design/contrast";
import { COLORS, button, labelHtml } from "./layout";

// Emails use the site's own colour and type values (src/app/globals.css), within what email
// clients allow.
describe("email look matches the site", () => {
  const tokens = readColorTokens();
  const tokenHexes = new Set(Object.values(tokens).map((hex) => hex.toLowerCase()));

  it("every email colour is a site colour token", () => {
    for (const [role, hex] of Object.entries(COLORS)) {
      expect(tokenHexes.has(hex.toLowerCase()), `${role} ${hex}`).toBe(true);
    }
  });

  it("muted text is the site's Stone", () => {
    expect(COLORS.muted.toLowerCase()).toBe(tokens.stone.toLowerCase());
  });

  it("small capital labels use the .label-caps spacing (0.14em)", () => {
    expect(labelHtml("Tracking")).toContain("letter-spacing:0.14em");
  });

  it("the button matches .btn-primary: 4px corners, 14px text with 0.08em spacing, Warm White on Olive", () => {
    const html = button("View your order", "https://example.com/orders/1").html;
    expect(html).toContain("border-radius:4px");
    expect(html).toContain("font-size:14px");
    expect(html).toContain("letter-spacing:0.08em");
    expect(html).toContain(`color:${tokens["warm-white"]}`);
    expect(html).toContain(`bgcolor="${tokens.olive}"`);
  });
});

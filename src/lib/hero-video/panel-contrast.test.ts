import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The hero text panel is olive-night at HERO_PANEL_OPACITY over the video, which swings between
// pure white (the fades) and near-black. The text must stay readable over both extremes.

const OLIVE_NIGHT = "#2f3624";
const WARM_WHITE = "#fbf8f1";
/** Keep in step with the `bg-olive-night/80` class in video-hero.tsx (checked below). Never below 0.72. */
const HERO_PANEL_OPACITY = 0.8;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function luminance([r, g, b]: number[]): number {
  const [lr, lg, lb] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

function contrast(a: number[], b: number[]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const over = (backdrop: string) =>
  rgb(OLIVE_NIGHT).map((c, i) => c * HERO_PANEL_OPACITY + rgb(backdrop)[i] * (1 - HERO_PANEL_OPACITY));

describe("hero text panel contrast", () => {
  it("is at least 4.5:1 over pure white", () => {
    expect(contrast(rgb(WARM_WHITE), over("#ffffff"))).toBeGreaterThanOrEqual(4.5);
  });
  it("is at least 4.5:1 over near-black", () => {
    expect(contrast(rgb(WARM_WHITE), over("#000000"))).toBeGreaterThanOrEqual(4.5);
  });
  it("uses the opacity this test assumes, and never less than 72%", () => {
    expect(HERO_PANEL_OPACITY).toBeGreaterThanOrEqual(0.72);
    const source = readFileSync("src/components/home/video-hero.tsx", "utf8");
    expect(source).toContain(`bg-olive-night/${HERO_PANEL_OPACITY * 100}`);
  });
});

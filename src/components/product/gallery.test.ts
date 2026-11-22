import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CatalogImage } from "@/lib/catalog/types";
import { ProductGallery } from "./gallery";

const image = (id: number): CatalogImage => ({
  id,
  variantId: null,
  alt: `Photo ${id}`,
  url400: `/img/${id}-400.jpg`,
  url800: `/img/${id}-800.jpg`,
  url1600: `/img/${id}-1600.jpg`,
  width: 800,
  height: 1000,
  videoUrl: null,
});

function markup(count: number) {
  return renderToStaticMarkup(
    createElement(ProductGallery, {
      images: Array.from({ length: count }, (_, i) => image(i + 1)),
      productName: "Test Tee",
      variants: [],
    }),
  );
}

describe("ProductGallery previous/next buttons", () => {
  const html = markup(3);
  const tag = (label: string) => html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? "";

  it("renders both buttons when there are several photos", () => {
    expect(tag("Previous photo")).not.toBe("");
    expect(tag("Next photo")).not.toBe("");
  });

  it("marks Previous aria-disabled on the first photo, never with the disabled attribute (that would drop focus)", () => {
    expect(tag("Previous photo")).toContain('aria-disabled="true"');
    expect(tag("Previous photo")).not.toMatch(/\sdisabled(=|\s|>)/);
  });

  it("leaves Next enabled on the first photo", () => {
    expect(tag("Next photo")).not.toContain('aria-disabled="true"');
    expect(tag("Next photo")).not.toMatch(/\sdisabled(=|\s|>)/);
  });

  it("renders no buttons for a single photo", () => {
    expect(markup(1)).not.toContain("Previous photo");
  });
});

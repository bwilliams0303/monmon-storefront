import { describe, expect, it } from "vitest";
import { formatAverage, reviewCountLabel, reviewerName, starsLabel } from "./format";
import { parseReviewsPage, reviewInputSchema } from "./schemas";

const valid = { productId: "12", rating: "5", title: "Great", body: "Really nice fabric." };

describe("reviewInputSchema", () => {
  it("accepts a valid form and trims text", () => {
    expect(reviewInputSchema.parse({ ...valid, title: "  Great  ", body: "  Really nice fabric.  " })).toEqual({
      productId: 12,
      rating: 5,
      title: "Great",
      body: "Really nice fabric.",
    });
  });

  it("allows an empty title", () => {
    expect(reviewInputSchema.safeParse({ ...valid, title: "" }).success).toBe(true);
  });

  it.each([
    ["rating 0", { rating: "0" }],
    ["rating 6", { rating: "6" }],
    ["fractional rating", { rating: "4.5" }],
    ["missing rating", { rating: undefined }],
    ["body under 10 chars", { body: "too short" }],
    ["body that is only spaces", { body: "            " }],
    ["body over 5000 chars", { body: "x".repeat(5001) }],
    ["title over 120 chars", { title: "x".repeat(121) }],
    ["non-numeric product id", { productId: "abc" }],
    ["zero product id", { productId: "0" }],
    ["huge product id", { productId: "99999999999" }],
  ])("rejects %s", (_name, override) => {
    expect(reviewInputSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });

  it("accepts the limits exactly", () => {
    expect(reviewInputSchema.safeParse({ ...valid, title: "x".repeat(120), body: "y".repeat(5000) }).success).toBe(true);
    expect(reviewInputSchema.safeParse({ ...valid, body: "y".repeat(10) }).success).toBe(true);
  });
});

describe("parseReviewsPage", () => {
  it("reads a positive page number and defaults to 1", () => {
    expect(parseReviewsPage("3")).toBe(3);
    expect(parseReviewsPage(["2", "5"])).toBe(2);
    for (const bad of [undefined, "", "0", "-1", "abc", "1.5", "99999"]) {
      expect(parseReviewsPage(bad)).toBe(1);
    }
  });
});

describe("review formatting", () => {
  it("formats the average with one decimal", () => {
    expect(formatAverage(4.5)).toBe("4.5");
    expect(formatAverage(4)).toBe("4.0");
    expect(formatAverage(4.4583)).toBe("4.5");
    expect(formatAverage(4.04)).toBe("4.0");
  });

  it("gives stars a text alternative", () => {
    expect(starsLabel(4.5)).toBe("4.5 out of 5 stars");
    expect(starsLabel(5)).toBe("5.0 out of 5 stars");
  });

  it("pluralizes the count", () => {
    expect(reviewCountLabel(1)).toBe("1 review");
    expect(reviewCountLabel(0)).toBe("0 reviews");
    expect(reviewCountLabel(12)).toBe("12 reviews");
  });

  it("shows a first name only, never an email", () => {
    expect(reviewerName("Ana Maria Lopez")).toBe("Ana");
    expect(reviewerName("  Sam ")).toBe("Sam");
    expect(reviewerName(null)).toBe("Verified buyer");
    expect(reviewerName("")).toBe("Verified buyer");
    expect(reviewerName("ana@example.com")).toBe("Verified buyer");
  });
});

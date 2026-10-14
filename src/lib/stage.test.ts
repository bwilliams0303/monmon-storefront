import { describe, expect, it } from "vitest";
import { isBrowseOnly, isIndexable } from "./stage";

describe("isBrowseOnly", () => {
  it("is on in production only while PAYMENTS_TEST_MODE is true", () => {
    expect(isBrowseOnly({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "true" })).toBe(true);
    expect(isBrowseOnly({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "false" })).toBe(false);
    expect(isBrowseOnly({ APP_STAGE: "production" })).toBe(false);
  });

  it("never applies to staging", () => {
    expect(isBrowseOnly({ APP_STAGE: "staging", PAYMENTS_TEST_MODE: "true" })).toBe(false);
    expect(isBrowseOnly({ APP_STAGE: "staging" })).toBe(false);
  });

  it("applies in development only when PAYMENTS_TEST_MODE is true (a local preview)", () => {
    expect(isBrowseOnly({ APP_STAGE: "development", PAYMENTS_TEST_MODE: "true" })).toBe(true);
    expect(isBrowseOnly({ APP_STAGE: "development" })).toBe(false);
    expect(isBrowseOnly({})).toBe(false);
    expect(isBrowseOnly({ PAYMENTS_TEST_MODE: "true" })).toBe(true);
  });

  it("only treats the exact value true as on", () => {
    expect(isBrowseOnly({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "TRUE" })).toBe(false);
    expect(isBrowseOnly({ APP_STAGE: "production", PAYMENTS_TEST_MODE: "1" })).toBe(false);
  });

  it("fails closed on an unrecognised stage", () => {
    expect(isBrowseOnly({ APP_STAGE: "prod" })).toBe(true);
  });
});

describe("isIndexable", () => {
  it("is true only in production", () => {
    expect(isIndexable({ APP_STAGE: "production" })).toBe(true);
    expect(isIndexable({ APP_STAGE: "staging" })).toBe(false);
    expect(isIndexable({ APP_STAGE: "development" })).toBe(false);
    expect(isIndexable({})).toBe(false);
  });
});

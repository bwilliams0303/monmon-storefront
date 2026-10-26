import { describe, expect, it } from "vitest";
import { isIndexable, isStoreClosed } from "./stage";

describe("isStoreClosed", () => {
  it("is open in production and development unless STORE_CLOSED or PAYMENTS_TEST_MODE is true", () => {
    for (const APP_STAGE of ["production", "development"]) {
      expect(isStoreClosed({ APP_STAGE })).toBe(false);
      expect(isStoreClosed({ APP_STAGE, STORE_CLOSED: "false", PAYMENTS_TEST_MODE: "false" })).toBe(false);
      expect(isStoreClosed({ APP_STAGE, STORE_CLOSED: "true" })).toBe(true);
      expect(isStoreClosed({ APP_STAGE, PAYMENTS_TEST_MODE: "true" })).toBe(true);
      expect(isStoreClosed({ APP_STAGE, STORE_CLOSED: "true", PAYMENTS_TEST_MODE: "true" })).toBe(true);
    }
  });

  it("keeps production closed on sandbox keys even when the store is marked open", () => {
    expect(isStoreClosed({ APP_STAGE: "production", STORE_CLOSED: "false", PAYMENTS_TEST_MODE: "true" })).toBe(true);
  });

  it("never applies to staging", () => {
    expect(isStoreClosed({ APP_STAGE: "staging" })).toBe(false);
    expect(isStoreClosed({ APP_STAGE: "staging", STORE_CLOSED: "true" })).toBe(false);
    expect(isStoreClosed({ APP_STAGE: "staging", PAYMENTS_TEST_MODE: "true" })).toBe(false);
    expect(isStoreClosed({ APP_STAGE: "staging", STORE_CLOSED: "true", PAYMENTS_TEST_MODE: "true" })).toBe(false);
  });

  it("treats an unset stage as development, so a laptop can preview the closed store", () => {
    expect(isStoreClosed({})).toBe(false);
    expect(isStoreClosed({ STORE_CLOSED: "true" })).toBe(true);
    expect(isStoreClosed({ PAYMENTS_TEST_MODE: "true" })).toBe(true);
  });

  it("only treats the exact value true as on", () => {
    for (const value of ["TRUE", "1", "yes", ""]) {
      expect(isStoreClosed({ APP_STAGE: "production", STORE_CLOSED: value })).toBe(false);
      expect(isStoreClosed({ APP_STAGE: "production", PAYMENTS_TEST_MODE: value })).toBe(false);
    }
  });

  it("fails closed on an unrecognised stage", () => {
    expect(isStoreClosed({ APP_STAGE: "prod" })).toBe(true);
    expect(isStoreClosed({ APP_STAGE: "prod", STORE_CLOSED: "false" })).toBe(true);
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

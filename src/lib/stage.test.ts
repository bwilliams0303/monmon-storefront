import { afterEach, describe, expect, it, vi } from "vitest";
import { isBrowseOnly, isIndexable, isPrelaunch } from "./stage";

afterEach(() => vi.unstubAllEnvs());

describe("isPrelaunch", () => {
  it("is on only for the exact value true", () => {
    expect(isPrelaunch({ PRELAUNCH: "true" })).toBe(true);
    for (const value of ["TRUE", "1", "false", "", "yes"]) {
      expect(isPrelaunch({ PRELAUNCH: value }), value).toBe(false);
    }
    expect(isPrelaunch({})).toBe(false);
  });

  it("does not depend on the stage", () => {
    expect(isPrelaunch({ APP_STAGE: "production", PRELAUNCH: "true" })).toBe(true);
    expect(isPrelaunch({ APP_STAGE: "production" })).toBe(false);
  });

  it("reads process.env by default", () => {
    vi.stubEnv("PRELAUNCH", "true");
    expect(isPrelaunch()).toBe(true);
    vi.stubEnv("PRELAUNCH", "");
    expect(isPrelaunch()).toBe(false);
  });
});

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

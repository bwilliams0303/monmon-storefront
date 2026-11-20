import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadSecrets, resetSecretsCache, type FetchParameters } from "./load.ts";

type Env = Record<string, string | undefined>;

beforeEach(() => resetSecretsCache());

const base = (): Env => ({
  SECRETS_PATH: "/monmonweb/staging",
  SECRET_NAMES: "DATABASE_URL,STRIPE_SECRET_KEY",
});
const stored = {
  "/monmonweb/staging/DATABASE_URL": "postgres://stored",
  "/monmonweb/staging/STRIPE_SECRET_KEY": "sk_test_stored",
};

describe("loadSecrets", () => {
  it("does nothing without SECRETS_PATH", async () => {
    const fetchParameters = vi.fn();
    await expect(loadSecrets({ env: {}, fetchParameters })).resolves.toBeUndefined();
    expect(fetchParameters).not.toHaveBeenCalled();
  });

  it("sets each variable from its parameter", async () => {
    const env = base();
    const fetchParameters = vi.fn<FetchParameters>(async () => stored);
    await loadSecrets({ env, fetchParameters });
    expect(fetchParameters).toHaveBeenCalledTimes(1);
    expect(fetchParameters).toHaveBeenCalledWith([
      "/monmonweb/staging/DATABASE_URL",
      "/monmonweb/staging/STRIPE_SECRET_KEY",
    ]);
    expect(env.DATABASE_URL).toBe("postgres://stored");
    expect(env.STRIPE_SECRET_KEY).toBe("sk_test_stored");
  });

  it("overwrites a value already in the environment", async () => {
    const env = { ...base(), DATABASE_URL: "old" };
    await loadSecrets({ env, fetchParameters: async () => stored });
    expect(env.DATABASE_URL).toBe("postgres://stored");
  });

  it("names missing variables and sets nothing", async () => {
    const env = base();
    const fetchParameters = async () => ({
      "/monmonweb/staging/DATABASE_URL": "postgres://sentinel-value",
    });
    const error = await loadSecrets({ env, fetchParameters }).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("STRIPE_SECRET_KEY");
    expect((error as Error).message).not.toContain("sentinel-value");
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it("refuses a path with no names", async () => {
    const fetchParameters = vi.fn();
    const env = { SECRETS_PATH: "/monmonweb/staging", SECRET_NAMES: " " };
    await expect(loadSecrets({ env, fetchParameters })).rejects.toThrow("SECRET_NAMES");
    expect(fetchParameters).not.toHaveBeenCalled();
  });

  it("reports a failed call without its message", async () => {
    const fetchParameters = async (): Promise<Record<string, string>> => {
      throw Object.assign(new Error("boom sentinel-value"), { name: "ThrottlingException" });
    };
    const error = await loadSecrets({ env: base(), fetchParameters }).catch((e: Error) => e);
    expect((error as Error).message).toContain("ThrottlingException");
    expect((error as Error).message).not.toContain("sentinel-value");
  });

  it("loads once under concurrency", async () => {
    const fetchParameters = vi.fn<FetchParameters>(async () => stored);
    const env = base();
    await Promise.all([loadSecrets({ env, fetchParameters }), loadSecrets({ env, fetchParameters })]);
    await loadSecrets({ env, fetchParameters });
    expect(fetchParameters).toHaveBeenCalledTimes(1);
  });

  it("retries after a failed load", async () => {
    const fetchParameters = vi
      .fn()
      .mockRejectedValueOnce(new Error("blip"))
      .mockResolvedValueOnce(stored);
    const env = base();
    await expect(loadSecrets({ env, fetchParameters })).rejects.toThrow();
    await expect(loadSecrets({ env, fetchParameters })).resolves.toBeUndefined();
    expect(fetchParameters).toHaveBeenCalledTimes(2);
  });

  it("asks for at most 10 names per call", async () => {
    const names = Array.from({ length: 12 }, (_, i) => `S${i}`);
    const env = { SECRETS_PATH: "/p", SECRET_NAMES: names.join(",") };
    const fetchParameters = vi.fn(async (full: string[]) =>
      Object.fromEntries(full.map((n) => [n, "v"])),
    );
    await loadSecrets({ env, fetchParameters });
    expect(fetchParameters).toHaveBeenCalledTimes(2);
    expect(fetchParameters.mock.calls[0][0]).toHaveLength(10);
    expect(fetchParameters.mock.calls[1][0]).toHaveLength(2);
  });
});

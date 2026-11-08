import { afterEach, describe, expect, it, vi } from "vitest";

const set = vi.fn();
vi.mock("next/headers", () => ({
  cookies: async () => ({ set, delete: vi.fn(), get: vi.fn() }),
}));

import { writeAuthTx, writeSessionCookies } from "./cookies";

afterEach(() => {
  set.mockClear();
  vi.unstubAllEnvs();
});

describe("auth cookie flags", () => {
  it("are Secure, HttpOnly and SameSite=Lax when running in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await writeSessionCookies({ idToken: "id", refreshToken: "refresh", expiresInSeconds: 3600 });
    await writeAuthTx({ state: "s", verifier: "v", returnTo: "/" } as never);
    expect(set).toHaveBeenCalledTimes(3);
    for (const [, , options] of set.mock.calls) {
      expect(options).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax" });
    }
  });
});

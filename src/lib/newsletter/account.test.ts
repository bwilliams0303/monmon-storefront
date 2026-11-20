import { beforeEach, describe, expect, it, vi } from "vitest";

const subscribe = vi.fn();
vi.mock("./service", () => ({ subscribe: (...args: unknown[]) => subscribe(...args) }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
const reportError = vi.fn();
vi.mock("@/lib/monitoring", () => ({ reportError: (...args: unknown[]) => reportError(...args) }));

import { subscribeNewAccount } from "./account";

const customer = { id: 7, email: " Pat@Example.test " };
const db = () => ({}) as never;
let queued: Array<() => unknown>;
const schedule = (work: () => unknown) => void queued.push(work);

beforeEach(() => {
  queued = [];
  subscribe.mockReset().mockResolvedValue(undefined);
  reportError.mockReset();
});

describe("subscribeNewAccount", () => {
  it("defers the work, then subscribes the cleaned-up address with source Account sign-up", async () => {
    subscribeNewAccount(customer, { isNewCustomer: true }, [], schedule, db);
    expect(subscribe).not.toHaveBeenCalled();
    await queued[0]();
    expect(subscribe).toHaveBeenCalledWith(expect.anything(), "pat@example.test", "Account sign-up");
  });

  it("is safe to call twice for the same address (Klaviyo ignores a repeat)", async () => {
    subscribeNewAccount(customer, { isNewCustomer: true }, [], schedule, db);
    subscribeNewAccount(customer, { isNewCustomer: true }, [], schedule, db);
    for (const work of queued) await work();
    expect(subscribe).toHaveBeenCalledTimes(2);
    expect(subscribe.mock.calls[0]).toEqual(subscribe.mock.calls[1]);
  });

  it("skips admins, whatever the letter case", () => {
    subscribeNewAccount(customer, { isNewCustomer: true }, ["pat@example.test"], schedule, db);
    expect(queued).toHaveLength(0);
  });

  it("skips a customer who already existed", () => {
    subscribeNewAccount(customer, { isNewCustomer: false }, [], schedule, db);
    expect(queued).toHaveLength(0);
  });

  it("never throws and never reports the address when the call fails", async () => {
    subscribe.mockRejectedValue(new Error("db down"));
    subscribeNewAccount(customer, { isNewCustomer: true }, [], schedule, db);
    await expect(queued[0]()).resolves.toBeUndefined();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(reportError.mock.calls[0][1])).not.toContain("example.test");
  });

  it("never throws when after() is unavailable", () => {
    const broken = () => {
      throw new Error("outside a request scope");
    };
    expect(() => subscribeNewAccount(customer, { isNewCustomer: true }, [], broken, db)).not.toThrow();
    expect(reportError).toHaveBeenCalledTimes(1);
  });
});

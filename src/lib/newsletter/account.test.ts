import { beforeEach, describe, expect, it, vi } from "vitest";

const addSignup = vi.fn();
vi.mock("./service", () => ({ addSignup: (...args: unknown[]) => addSignup(...args) }));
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
  addSignup.mockReset().mockResolvedValue(undefined);
  reportError.mockReset();
});

describe("subscribeNewAccount", () => {
  it("defers the work, then adds the cleaned-up address with source account", async () => {
    subscribeNewAccount(customer, { isNewCustomer: true }, [], schedule, db);
    expect(addSignup).not.toHaveBeenCalled();
    await queued[0]();
    expect(addSignup).toHaveBeenCalledWith(expect.anything(), { email: "pat@example.test", source: "account" });
  });

  it("is safe to call twice for the same address (the list ignores a repeat)", async () => {
    subscribeNewAccount(customer, { isNewCustomer: true }, [], schedule, db);
    subscribeNewAccount(customer, { isNewCustomer: true }, [], schedule, db);
    for (const work of queued) await work();
    expect(addSignup).toHaveBeenCalledTimes(2);
    expect(addSignup.mock.calls[0]).toEqual(addSignup.mock.calls[1]);
  });

  it("skips admins, whatever the letter case", () => {
    subscribeNewAccount(customer, { isNewCustomer: true }, ["pat@example.test"], schedule, db);
    expect(queued).toHaveLength(0);
  });

  it("skips a customer who already existed", () => {
    subscribeNewAccount(customer, { isNewCustomer: false }, [], schedule, db);
    expect(queued).toHaveLength(0);
  });

  it("never throws and never reports the address when the insert fails", async () => {
    addSignup.mockRejectedValue(new Error("db down"));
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

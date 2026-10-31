import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/email", () => ({ sendEmail: async () => {} }));
vi.mock("@/lib/env", () => ({ env: () => ({ PASSWORD_RESET_SECRET: "x".repeat(40) }) }));
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({}) }));
const ensureWelcomeOffer = vi.fn(async () => "issued");
vi.mock("./offer", () => ({ ensureWelcomeOffer: (...args: unknown[]) => ensureWelcomeOffer(...(args as [])) }));

import { scheduleWelcomeOffer } from "./schedule";

const deps = () => ({ db: {}, stripe: {}, sendEmail: async () => {}, secret: "s", adminEmails: [] }) as never;
const customer = { id: 7, email: "Pat@Example.test" };

describe("scheduleWelcomeOffer", () => {
  it("defers the work, then starts the offer for the customer", async () => {
    const queued: Array<() => unknown> = [];
    ensureWelcomeOffer.mockClear();
    scheduleWelcomeOffer(customer, { isNewCustomer: true }, [], (w) => void queued.push(w), deps);
    expect(ensureWelcomeOffer).not.toHaveBeenCalled();
    await queued[0]();
    expect(ensureWelcomeOffer).toHaveBeenCalledWith(expect.anything(), customer, { isNewCustomer: true });
  });

  it("does nothing for an admin, whatever the letter case", () => {
    const schedule = vi.fn();
    scheduleWelcomeOffer(customer, { isNewCustomer: true }, ["pat@example.test"], schedule, deps);
    expect(schedule).not.toHaveBeenCalled();
  });

  it("never throws, even outside a request where after() is unavailable", () => {
    const schedule = () => {
      throw new Error("after() was called outside a request scope");
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => scheduleWelcomeOffer(customer, { isNewCustomer: true }, [], schedule, deps)).not.toThrow();
  });
});

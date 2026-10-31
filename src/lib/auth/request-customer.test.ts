import { beforeEach, describe, expect, it, vi } from "vitest";

const upsertCustomerTracked = vi.fn();
vi.mock("./customer", () => ({ upsertCustomerTracked: (...args: unknown[]) => upsertCustomerTracked(...args) }));
const scheduleWelcomeOffer = vi.fn();
vi.mock("@/lib/welcome/schedule", () => ({ scheduleWelcomeOffer: (...args: unknown[]) => scheduleWelcomeOffer(...args) }));

const subscribeNewAccount = vi.fn();
vi.mock("@/lib/newsletter/account", () => ({ subscribeNewAccount: (...args: unknown[]) => subscribeNewAccount(...args) }));

import { upsertRequestCustomer } from "./request-customer";

const session = { sub: "s", email: "a@example.test" } as never;
const db = {} as never;
const row = { id: 3, email: "a@example.test" };

beforeEach(() => {
  upsertCustomerTracked.mockReset();
  scheduleWelcomeOffer.mockReset();
  subscribeNewAccount.mockReset();
});

describe("upsertRequestCustomer", () => {
  it("starts the welcome offer when this call inserted the row", async () => {
    upsertCustomerTracked.mockResolvedValue({ customer: row, created: true });
    expect(await upsertRequestCustomer(db, session, ["owner@example.test"])).toBe(row);
    expect(scheduleWelcomeOffer).toHaveBeenCalledWith(row, { isNewCustomer: true }, ["owner@example.test"]);
    expect(subscribeNewAccount).toHaveBeenCalledWith(row, { isNewCustomer: true }, ["owner@example.test"]);
  });

  it("does no welcome work for a row that already existed", async () => {
    upsertCustomerTracked.mockResolvedValue({ customer: row, created: false });
    expect(await upsertRequestCustomer(db, session)).toBe(row);
    expect(scheduleWelcomeOffer).not.toHaveBeenCalled();
    expect(subscribeNewAccount).not.toHaveBeenCalled();
  });
});

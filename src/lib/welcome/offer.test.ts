import { eq, inArray, like } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { CONCURRENT_TEST_TIMEOUT_MS, createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { customers, discountCodes, welcomeOfferClaims, type Db } from "@/lib/db";
import type { OneTimeStripe } from "@/lib/discounts/one-time";
import { hashWelcomeEmail } from "./normalize";
import { ensureWelcomeOffer, type WelcomeDeps } from "./offer";

const run = tag();
const SECRET = "welcome-test-secret-".padEnd(40, "x");

/** A fake Stripe that numbers what it creates and can be told to fail. */
/** Numbered across the whole file: every fake shares one database, so ids must not repeat. */
let n = 0;
function fakeStripe() {
  const state = { failCoupon: 0, promoActive: new Map<string, boolean>(), couponParams: [] as unknown[] };
  const stripe = {
    coupons: {
      create: vi.fn(async (params: unknown) => {
        if (state.failCoupon > 0) {
          state.failCoupon--;
          throw new Error("stripe down");
        }
        state.couponParams.push(params);
        return { id: `coupon_${run}_${++n}` };
      }),
      del: vi.fn(async (id: string) => ({ id, deleted: true })),
    },
    promotionCodes: {
      create: vi.fn(async (params: { active?: boolean }) => {
        const id = `promo_${run}_${++n}`;
        state.promoActive.set(id, params.active ?? true);
        return { id };
      }),
      update: vi.fn(async (id: string, params: { active?: boolean }) => {
        if (params.active !== undefined) state.promoActive.set(id, params.active);
        return { id };
      }),
      list: vi.fn(),
    },
  };
  return { stripe: stripe as unknown as OneTimeStripe, state, mocks: stripe };
}

describe.skipIf(!databaseUrl)("ensureWelcomeOffer (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  let counter = 0;
  const hashes: string[] = [];

  afterAll(async () => {
    await testDb.delete(welcomeOfferClaims).where(inArray(welcomeOfferClaims.emailHash, hashes));
    await testDb.delete(discountCodes).where(like(discountCodes.stripeCouponId, `coupon_${run}_%`));
    await testDb.delete(customers).where(like(customers.cognitoSub, `welcome-${run}-%`));
    await pool.end();
  });

  async function makeCustomer(email: string) {
    hashes.push(hashWelcomeEmail(email, SECRET));
    const [row] = await testDb
      .insert(customers)
      .values({ cognitoSub: `welcome-${run}-${++counter}`, email })
      .returning();
    return row;
  }

  const email = (label: string) => `${label}-${run}@example.test`;
  const claimFor = async (address: string) =>
    (await testDb.select().from(welcomeOfferClaims).where(eq(welcomeOfferClaims.emailHash, hashWelcomeEmail(address, SECRET))))[0];

  function setup(overrides: Partial<WelcomeDeps> = {}) {
    const fake = fakeStripe();
    const sendEmail = vi.fn(async () => {});
    const deps: WelcomeDeps = { db, stripe: fake.stripe, sendEmail, secret: SECRET, adminEmails: [], ...overrides };
    return { deps, sendEmail, ...fake };
  }

  it("gives a new customer one welcome code, bound to them, and emails it", async () => {
    const address = email("new");
    const customer = await makeCustomer(address);
    const { deps, sendEmail, state } = setup();

    expect(await ensureWelcomeOffer(deps, customer, { isNewCustomer: true })).toBe("issued");

    const claim = await claimFor(address);
    expect(claim?.discountCodeId).not.toBeNull();
    const [code] = await testDb.select().from(discountCodes).where(eq(discountCodes.id, claim.discountCodeId as number));
    expect(code).toMatchObject({
      kind: "welcome",
      percentOff: 10,
      amountOffCents: null,
      maxRedemptions: 1,
      issuedToCustomerId: customer.id,
      active: true,
      expiresAt: null,
    });
    expect(code.code).toMatch(/^WELCOME[A-Z2-9]{8}$/);
    expect(state.couponParams).toEqual([{ percent_off: 10, duration: "once", name: "Welcome code" }]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const sent = (sendEmail.mock.calls[0] as unknown as [{ to: string; html: string }])[0];
    expect(sent.to).toBe(address);
    expect(sent.html).toContain(code.code);
  });

  it("stores only a hash of the address", async () => {
    const address = email("hashonly");
    const customer = await makeCustomer(address);
    await ensureWelcomeOffer(setup().deps, customer, { isNewCustomer: true });
    const claim = await claimFor(address);
    expect(claim.emailHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(claim)).not.toContain("hashonly");
  });

  it("makes one code when two sign-ins run at the same moment", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const address = email("race");
    const customer = await makeCustomer(address);
    const { deps, sendEmail, mocks } = setup();

    const results = await Promise.all([
      ensureWelcomeOffer(deps, customer, { isNewCustomer: true }),
      ensureWelcomeOffer(deps, customer, { isNewCustomer: true }),
    ]);

    expect(results.filter((r) => r === "issued")).toHaveLength(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(mocks.coupons.create).toHaveBeenCalledTimes(1);
    expect(await testDb.select().from(discountCodes).where(eq(discountCodes.issuedToCustomerId, customer.id))).toHaveLength(1);
  });

  it("does nothing on a later sign-in once the code was sent", async () => {
    const customer = await makeCustomer(email("again"));
    const { deps, sendEmail } = setup();
    await ensureWelcomeOffer(deps, customer, { isNewCustomer: true });
    expect(await ensureWelcomeOffer(deps, customer, { isNewCustomer: true })).toBe("skipped");
    expect(await ensureWelcomeOffer(deps, customer, { isNewCustomer: false })).toBe("skipped");
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("gives an existing customer nothing merely for signing in again", async () => {
    const address = email("old");
    const customer = await makeCustomer(address);
    const { deps, sendEmail } = setup();
    expect(await ensureWelcomeOffer(deps, customer, { isNewCustomer: false })).toBe("skipped");
    expect(await claimFor(address)).toBeUndefined();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("gives no second code to someone who deletes the account and signs up again, however they spell the address", async () => {
    const base = `Re.Turn${run}`;
    const first = await makeCustomer(`${base}@gmail.com`);
    const { deps, sendEmail } = setup();
    expect(await ensureWelcomeOffer(deps, first, { isNewCustomer: true })).toBe("issued");

    await testDb.delete(customers).where(eq(customers.id, first.id));
    expect(await claimFor(`${base}@gmail.com`)).toBeDefined(); // the claim outlives the account

    for (const again of [`${base}@gmail.com`, `return${run.toLowerCase()}+sale@googlemail.com`]) {
      const second = await makeCustomer(again);
      expect(await ensureWelcomeOffer(deps, second, { isNewCustomer: true })).toBe("skipped");
      await testDb.delete(customers).where(eq(customers.id, second.id));
    }
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("skips admins", async () => {
    const address = email("boss");
    const customer = await makeCustomer(address);
    const { deps, sendEmail } = setup({ adminEmails: [address] });
    expect(await ensureWelcomeOffer(deps, customer, { isNewCustomer: true })).toBe("skipped");
    expect(await claimFor(address)).toBeUndefined();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("leaves a retryable claim when Stripe fails, and the next sign-in finishes it", async () => {
    const address = email("stripefail");
    const customer = await makeCustomer(address);
    const { deps, sendEmail, state } = setup();
    state.failCoupon = 1;
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await ensureWelcomeOffer(deps, customer, { isNewCustomer: true })).toBe("failed");
    expect((await claimFor(address)).discountCodeId).toBeNull();
    expect(sendEmail).not.toHaveBeenCalled();
    // The log line names no email address.
    expect(logged.mock.calls.map((c) => String(c[0])).join("\n")).not.toContain(address);
    logged.mockRestore();

    // A later sign-in is not "new", but the unfinished claim is still retried.
    expect(await ensureWelcomeOffer(deps, customer, { isNewCustomer: false })).toBe("issued");
    expect((await claimFor(address)).discountCodeId).not.toBeNull();
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("leaves a retryable claim and switches the code off when the email fails", async () => {
    const address = email("mailfail");
    const customer = await makeCustomer(address);
    const { deps, sendEmail, state } = setup();
    sendEmail.mockRejectedValueOnce(new Error("ses down"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await ensureWelcomeOffer(deps, customer, { isNewCustomer: true })).toBe("failed");
    logged.mockRestore();
    expect((await claimFor(address)).discountCodeId).toBeNull();
    const undelivered = await testDb.select().from(discountCodes).where(eq(discountCodes.issuedToCustomerId, customer.id));
    expect(undelivered).toHaveLength(1);
    expect(undelivered[0]).toMatchObject({ active: false, deactivatedReason: "Welcome email failed" });
    expect(state.promoActive.get(undelivered[0].stripePromotionCodeId as string)).toBe(false);

    expect(await ensureWelcomeOffer(deps, customer, { isNewCustomer: false })).toBe("issued");
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });
});

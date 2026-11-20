import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { orders, type Db } from "@/lib/db";
import {
  checkPaidWithoutOrder,
  MAX_PAGES,
  paidAtMs,
  SUMMARY_MAX_IDS,
  type PaidCheckoutSession,
  type PaidSessionsStripe,
} from "./paid-without-order";

const reported = vi.hoisted(() => vi.fn());
vi.mock("../lib/monitoring", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/monitoring")>()),
  reportError: reported,
}));

const MIN = 60_000;
/** Minute 30, so only the 15-minute check runs: it owns payments after 10:10 up to 10:25. */
const NOW = new Date("2026-11-10T10:30:00Z");
/** Minute 0: the hourly summary runs too. Its 15-minute window is after 10:40 up to 10:55. */
const HOURLY = new Date("2026-11-10T11:00:00Z");

const ago = (now: Date, minutes: number) => Math.floor((now.getTime() - minutes * MIN) / 1000);

let counter = 0;
const run = tag();

/** A paid Checkout Session of the `development` stage whose charge was created `paidMinutesAgo` ago. */
function session(now: Date, paidMinutesAgo: number, overrides: Partial<PaidCheckoutSession> = {}): PaidCheckoutSession {
  const id = `cs_test_${run}_${++counter}`;
  return {
    id,
    created: ago(now, paidMinutesAgo + 3),
    payment_status: "paid",
    metadata: { holdIds: "1,2", stage: "development" },
    payment_intent: { latest_charge: { created: ago(now, paidMinutesAgo) } },
    ...overrides,
  };
}

/** Fake Stripe: serves `sessions` in pages of `pageSize` and records every list call. */
function fakeStripe(sessions: PaidCheckoutSession[], pageSize = 100) {
  const list = vi.fn(async (params: { starting_after?: string }) => {
    const start = params.starting_after ? sessions.findIndex((s) => s.id === params.starting_after) + 1 : 0;
    const data = sessions.slice(start, start + pageSize);
    return { data, has_more: start + pageSize < sessions.length };
  });
  return { stripe: { checkout: { sessions: { list } } } as unknown as PaidSessionsStripe, list };
}

beforeEach(() => reported.mockClear());

describe("the cron stays a standalone Lambda", () => {
  it("imports nothing that needs Next.js", () => {
    const source = readFileSync(new URL("./paid-without-order.ts", import.meta.url), "utf8");
    const imports = source.split("\n").filter((line) => /^\s*import .* from /.test(line));
    for (const line of imports) {
      if (line.includes("import type")) continue;
      expect(line).not.toMatch(/server-only|"@\/|"\.\.\/lib\/(env|stripe)"|"\.\.\/lib\/db"/);
    }
  });
});

describe("paidAtMs", () => {
  it("uses the charge time when Stripe returned it", () => {
    expect(paidAtMs({ id: "x", created: 100, payment_status: "paid", payment_intent: { latest_charge: { created: 160 } } })).toBe(
      160_000,
    );
  });

  it("falls back to a late bound after creation (hold time plus one job interval) when there is no charge time", () => {
    const created = 1_000_000;
    for (const payment_intent of [null, "pi_1", { latest_charge: "ch_1" }, { latest_charge: null }, undefined]) {
      const at = paidAtMs({ id: "x", created, payment_status: "paid", payment_intent });
      expect(at).toBe(created * 1000 + 30 * MIN);
    }
  });
});

describe.skipIf(!databaseUrl)("checkPaidWithoutOrder (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(async () => {
    await pool.end();
  });

  async function addOrder(tx: Parameters<Parameters<typeof inRollback>[0]>[0], sessionId: string) {
    await tx.insert(orders).values({
      stripeCheckoutSessionId: sessionId,
      email: "test@example.invalid",
      subtotalCents: 100,
      totalCents: 100,
    });
  }

  const check = (tx: unknown, stripe: PaidSessionsStripe, now: Date, extra: { deadline?: number } = {}) =>
    checkPaidWithoutOrder({ db: tx as Db, stripe, stage: "development", now, ...extra });

  it("is silent when the order exists", () =>
    inRollback(async (tx) => {
      const paid = session(NOW, 7);
      await addOrder(tx, paid.id);
      const result = await check(tx, fakeStripe([paid]).stripe, NOW);
      expect(reported).not.toHaveBeenCalled();
      expect(result).toMatchObject({ checked: 1, reported: [], stillMissing: null });
    }));

  it("reports a paid session with no order once it is old enough, with ids and minutes only", () =>
    inRollback(async (tx) => {
      const paid = session(NOW, 7);
      const result = await check(tx, fakeStripe([paid]).stripe, NOW);
      expect(reported).toHaveBeenCalledTimes(1);
      const [error, context] = reported.mock.calls[0] as [Error, { label: string }];
      expect(error.message).toBe(`Paid checkout session ${paid.id} has no order (paid about 7 minutes ago)`);
      expect(context.label).toBe("Paid in Stripe but no order");
      expect(result).toMatchObject({ reported: [paid.id] });
    }));

  it("is silent when the payment is too recent (the webhook may still be coming)", () =>
    inRollback(async (tx) => {
      const result = await check(tx, fakeStripe([session(NOW, 1), session(NOW, 4)]).stripe, NOW);
      expect(reported).not.toHaveBeenCalled();
      expect(result).toMatchObject({ checked: 2, reported: [] });
    }));

  it("is silent for a session of another stage, or one we did not create", () =>
    inRollback(async (tx) => {
      const other = session(NOW, 7, { metadata: { holdIds: "1", stage: "staging" } });
      const noStage = session(NOW, 7, { metadata: { holdIds: "1" } });
      const noHolds = session(NOW, 7, { metadata: { stage: "development" } });
      const noMeta = session(NOW, 7, { metadata: null });
      const result = await check(tx, fakeStripe([other, noStage, noHolds, noMeta]).stripe, NOW);
      expect(reported).not.toHaveBeenCalled();
      expect(result).toMatchObject({ checked: 0 });
    }));

  it("is silent for a session that is not paid", () =>
    inRollback(async (tx) => {
      const unpaid = session(NOW, 7, { payment_status: "unpaid" });
      const free = session(NOW, 7, { payment_status: "no_payment_required" });
      await check(tx, fakeStripe([unpaid, free]).stripe, NOW);
      expect(reported).not.toHaveBeenCalled();
    }));

  it("reports a session once across consecutive runs 15 minutes apart", () =>
    inRollback(async (tx) => {
      // Paid at 10:08 (UTC). The run at 10:15 sees it 7 minutes old; the runs before and after must not.
      const paid = session(NOW, 22); // 10:08
      const { stripe } = fakeStripe([paid]);
      for (const time of ["09:45", "10:00", "10:15", "10:30", "10:45"]) {
        // A late start inside the minute must not move the window.
        await check(tx, stripe, new Date(`2026-11-10T${time}:41Z`));
      }
      expect(reported).toHaveBeenCalledTimes(1);
      expect(reported.mock.calls[0][0].message).toContain(paid.id);
    }));

  it("covers every payment minute exactly once across back-to-back runs, each reported 5 to 20 minutes after payment", () =>
    inRollback(async (tx) => {
      const sessions = Array.from({ length: 90 }, (_, i) => session(NOW, 20 + i)); // paid 10:10 .. 08:41
      const { stripe } = fakeStripe(sessions);
      const paidAt = new Map(sessions.map((s) => [s.id, (s.payment_intent as { latest_charge: { created: number } }).latest_charge.created * 1000]));
      const delays: number[] = [];
      let seen = 0;
      for (let minute = 0; minute < 180; minute += 15) {
        // Every run starts 41 seconds late.
        const at = new Date(Date.UTC(2026, 10, 10, 8 + Math.floor(minute / 60), minute % 60, 41));
        await check(tx, stripe, at);
        for (; seen < reported.mock.calls.length; seen++) {
          const message = (reported.mock.calls[seen][0] as Error).message;
          if (!message.startsWith("Paid checkout session ")) continue;
          delays.push((at.getTime() - paidAt.get(message.split(" ")[3])!) / MIN);
        }
      }
      const ids = reported.mock.calls
        .map(([error]) => (error as Error).message)
        .filter((message) => message.startsWith("Paid checkout session "))
        .map((message) => message.split(" ")[3]);
      // Every session was reported, and none twice.
      expect(ids.sort()).toEqual(sessions.map((s) => s.id).sort());
      // The worst case from payment to the report is the grace period plus one full window.
      expect(Math.min(...delays)).toBeGreaterThan(5);
      expect(Math.max(...delays)).toBeLessThan(20 + 1);
    }));

  it("hands a payment on a window edge to exactly one run: the later one owns its end, the earlier one its start", () =>
    inRollback(async (tx) => {
      const edge = session(NOW, 20); // exactly 10:10: the end of the 09:55 to 10:10 window, the start of the next
      const { stripe } = fakeStripe([edge]);
      await check(tx, stripe, new Date("2026-11-10T10:30:00Z"));
      expect(reported).not.toHaveBeenCalled();
      await check(tx, stripe, new Date("2026-11-10T10:15:00Z"));
      expect(reported).toHaveBeenCalledTimes(1);
    }));

  it("acts on every run, whatever the minute (the schedule decides when it runs, not this check)", () =>
    inRollback(async (tx) => {
      const { stripe, list } = fakeStripe([session(NOW, 7)]);
      const minutes = [1, 2, 5, 7, 14, 15, 29, 31, 59];
      for (const minute of minutes) {
        const result = await check(tx, stripe, new Date(Date.UTC(2026, 10, 10, 10, minute, 0)));
        expect(result).not.toBe("skipped");
      }
      expect(list).toHaveBeenCalledTimes(minutes.length);
    }));

  it("asks Stripe only for completed sessions created recently, with the charge expanded", () =>
    inRollback(async (tx) => {
      const { stripe, list } = fakeStripe([]);
      await check(tx, stripe, NOW);
      const params = list.mock.calls[0][0] as unknown as Record<string, unknown>;
      expect(params).toMatchObject({ status: "complete", limit: 100, expand: ["data.payment_intent.latest_charge"] });
      // 10:10 window start minus a 1 hour look-back for sessions paid long after they were created.
      expect((params.created as { gte: number }).gte).toBe(Math.floor(Date.parse("2026-11-10T09:10:00Z") / 1000));
    }));

  it("uses the safe bound when the charge time is missing, so it waits longer before alerting", () =>
    inRollback(async (tx) => {
      // Created 28 minutes ago: bound = created + 30 minutes = 2 minutes from now, too recent. Silent.
      const early = session(NOW, 0, { created: ago(NOW, 28), payment_intent: "pi_1" });
      await check(tx, fakeStripe([early]).stripe, NOW);
      expect(reported).not.toHaveBeenCalled();
      // Created 55 minutes ago: bound = 25 minutes ago, before this run's window: not this run's.
      const before = session(NOW, 0, { created: ago(NOW, 55), payment_intent: null });
      await check(tx, fakeStripe([before]).stripe, NOW);
      expect(reported).not.toHaveBeenCalled();
      // Created 40 minutes ago: bound = 10 minutes ago, inside the window: reported.
      const late = session(NOW, 0, { created: ago(NOW, 40), payment_intent: null });
      await check(tx, fakeStripe([late]).stripe, NOW);
      expect(reported).toHaveBeenCalledTimes(1);
    }));

  describe("hourly summary", () => {
    it("lists every still-missing session of the last 48 hours in one report, apart from this run's own", () =>
      inRollback(async (tx) => {
        const fresh = session(HOURLY, 7); // this run's own: gets its own report
        const old = session(HOURLY, 40);
        const veryOld = session(HOURLY, 47 * 60);
        const tooOld = session(HOURLY, 49 * 60); // beyond 48 hours: forgotten
        const have = session(HOURLY, 90);
        await addOrder(tx, have.id);
        const result = await check(tx, fakeStripe([fresh, old, veryOld, tooOld, have]).stripe, HOURLY);

        expect(reported).toHaveBeenCalledTimes(2);
        expect(reported.mock.calls[0][0].message).toContain(fresh.id);
        const summary = reported.mock.calls[1][0] as Error;
        expect(summary.message).toBe(
          `2 paid checkout session(s) from the last 48 hours still have no order: ${old.id}, ${veryOld.id}`,
        );
        expect(summary.message).not.toContain(tooOld.id);
        expect(summary.message).not.toContain(have.id);
        expect(result).toMatchObject({ reported: [fresh.id], stillMissing: 2 });
      }));

    it("names at most 10 ids but counts them all", () =>
      inRollback(async (tx) => {
        const sessions = Array.from({ length: 13 }, (_, i) => session(HOURLY, 30 + i));
        await check(tx, fakeStripe(sessions).stripe, HOURLY);
        expect(reported).toHaveBeenCalledTimes(1);
        const message = (reported.mock.calls[0][0] as Error).message;
        expect(message).toContain("13 paid checkout session(s)");
        expect(message).toContain("and 3 more");
        expect(message.match(/cs_test_/g)).toHaveLength(SUMMARY_MAX_IDS);
      }));

    it("runs on the first run of the hour only, even when that run starts a little late", () =>
      inRollback(async (tx) => {
        const old = session(HOURLY, 120);
        const { stripe } = fakeStripe([old]);
        const summaries = () =>
          reported.mock.calls.filter(([error]) => (error as Error).message.includes("still have no order")).length;
        for (const time of ["10:15", "10:30", "10:45"]) await check(tx, stripe, new Date(`2026-11-10T${time}:00Z`));
        expect(summaries()).toBe(0);
        await check(tx, stripe, new Date("2026-11-10T11:03:00Z")); // a late first run of the hour
        expect(summaries()).toBe(1);
        await check(tx, stripe, new Date("2026-11-10T11:15:00Z"));
        expect(summaries()).toBe(1);
      }));

    it("says nothing when nothing is missing", () =>
      inRollback(async (tx) => {
        const paid = session(HOURLY, 30);
        await addOrder(tx, paid.id);
        const result = await check(tx, fakeStripe([paid]).stripe, HOURLY);
        expect(reported).not.toHaveBeenCalled();
        expect(result).toMatchObject({ stillMissing: 0 });
      }));
  });

  describe("paging", () => {
    it("follows pages with starting_after and finds a session on a later page", () =>
      inRollback(async (tx) => {
        const filler = Array.from({ length: 5 }, () => session(NOW, 1));
        const target = session(NOW, 7);
        const { stripe, list } = fakeStripe([...filler, target], 2);
        await check(tx, stripe, NOW);
        expect(list).toHaveBeenCalledTimes(3);
        expect(list.mock.calls[1][0]).toMatchObject({ starting_after: filler[1].id });
        expect(reported).toHaveBeenCalledTimes(1);
      }));

    it("stops at the page cap and says the result is incomplete", () =>
      inRollback(async (tx) => {
        const many = Array.from({ length: (MAX_PAGES + 3) * 2 }, () => session(NOW, 1));
        const { stripe, list } = fakeStripe(many, 2);
        const result = await check(tx, stripe, NOW);
        expect(list).toHaveBeenCalledTimes(MAX_PAGES);
        expect(result).toMatchObject({ incomplete: true });
      }));

    it("stops fetching once the deadline has passed", () =>
      inRollback(async (tx) => {
        const { stripe, list } = fakeStripe([session(NOW, 7)]);
        const result = await check(tx, stripe, NOW, { deadline: Date.now() - 1 });
        expect(list).not.toHaveBeenCalled();
        expect(result).toMatchObject({ incomplete: true });
      }));
  });

  it("throws when Stripe fails, so the job records a failed step (and reports nothing itself)", () =>
    inRollback(async (tx) => {
      const stripe = { checkout: { sessions: { list: vi.fn().mockRejectedValue(new Error("stripe is down")) } } } as unknown as PaidSessionsStripe;
      await expect(check(tx, stripe, NOW)).rejects.toThrow("stripe is down");
      expect(reported).not.toHaveBeenCalled();
    }));
});

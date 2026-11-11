import { describe, expect, it } from "vitest";
import { fakeCheckoutSession } from "./test-utils";
import { inspectSession } from "./session";
import { isOurPaidSession, isOurSession } from "./session-rules.ts";

// Characterization of which Checkout Sessions are "ours" and paid, through inspectSession.
describe("inspectSession: ours and paid", () => {
  const inspect = (mutate: (s: ReturnType<typeof fakeCheckoutSession>["session"]) => void, stage = "development" as const) => {
    const { session } = fakeCheckoutSession({ id: "cs_1", lines: [{ variantId: 1, quantity: 1 }], holdIds: [1] });
    mutate(session);
    return inspectSession(session, stage);
  };

  it("is ours when holdIds is present and the stage matches", () => {
    expect(inspect(() => undefined)).toMatchObject({ ours: true, paid: true });
  });

  it("is ours when holdIds is present but empty (presence counts, not content)", () => {
    expect(inspect((s) => { s.metadata.holdIds = ""; }).ours).toBe(true);
  });

  it("is not ours on another stage", () => {
    expect(inspect((s) => { s.metadata.stage = "staging"; }).ours).toBe(false);
  });

  it("is not ours without holdIds", () => {
    expect(inspect((s) => { delete (s.metadata as Record<string, unknown>).holdIds; }).ours).toBe(false);
  });

  it("is not ours without metadata at all", () => {
    expect(inspect((s) => { (s as { metadata: unknown }).metadata = null; }).ours).toBe(false);
  });

  it("reports unpaid separately from ours", () => {
    expect(inspect((s) => { s.payment_status = "unpaid"; })).toMatchObject({ ours: true, paid: false });
  });
});

describe("isOurSession / isOurPaidSession", () => {
  const ours = { holdIds: "1,2", stage: "staging" };

  it("requires holdIds AND a matching stage", () => {
    expect(isOurSession(ours, "staging")).toBe(true);
    expect(isOurSession({ holdIds: "", stage: "staging" }, "staging")).toBe(true);
    expect(isOurSession(ours, "development")).toBe(false);
    expect(isOurSession({ stage: "staging" }, "staging")).toBe(false);
    expect(isOurSession({ holdIds: "1" }, "staging")).toBe(false);
    expect(isOurSession(null, "staging")).toBe(false);
    expect(isOurSession(undefined, "staging")).toBe(false);
  });

  it("is ours and paid only when paid", () => {
    expect(isOurPaidSession({ payment_status: "paid", metadata: ours }, "staging")).toBe(true);
    expect(isOurPaidSession({ payment_status: "unpaid", metadata: ours }, "staging")).toBe(false);
    expect(isOurPaidSession({ payment_status: "paid", metadata: ours }, "production")).toBe(false);
    expect(isOurPaidSession({ payment_status: "paid" }, "staging")).toBe(false);
  });

  it("agrees with inspectSession for every combination", () => {
    for (const paymentStatus of ["paid", "unpaid"]) {
      for (const metadata of [ours, { stage: "staging" }, { holdIds: "1", stage: "development" }, null]) {
        for (const stage of ["staging", "development"] as const) {
          const inspected = inspectSession(
            {
              id: "cs_1",
              payment_status: paymentStatus,
              metadata,
              payment_intent: null,
              amount_subtotal: null,
              amount_total: null,
              total_details: null,
              customer_details: null,
            },
            stage,
          );
          expect(isOurSession(metadata, stage)).toBe(inspected.ours);
          expect(isOurPaidSession({ payment_status: paymentStatus, metadata }, stage)).toBe(
            inspected.ours && inspected.paid,
          );
        }
      }
    }
  });
});

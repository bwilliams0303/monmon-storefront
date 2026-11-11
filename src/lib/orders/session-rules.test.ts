import { describe, expect, it } from "vitest";
import { fakeCheckoutSession } from "./test-utils";
import { inspectSession } from "./session";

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

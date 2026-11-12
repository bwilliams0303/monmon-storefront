// The one rule for "is this Checkout Session ours", shared by the webhook (orders/session.ts) and the
// paid-without-order check (src/jobs). The job runs in its own Lambda, so this file stays free of "@/"
// imports and "server-only": relative imports with explicit .ts.
import { SESSION_METADATA } from "../checkout/stripe-metadata.ts";
import type { AppStage } from "../stage.ts";

type SessionMetadata = Record<string, string> | null | undefined;

/**
 * Whether this deployment created the session. Every session we create carries holdIds and the stage
 * in its metadata. Development and staging share one Stripe sandbox, so each one's webhook also
 * receives the other's sessions; those must not become orders here. Only the presence of holdIds
 * counts (an empty value is still ours).
 */
export function isOurSession(metadata: SessionMetadata, stage: AppStage): boolean {
  return (
    metadata?.[SESSION_METADATA.holdIds] !== undefined && metadata?.[SESSION_METADATA.stage] === stage
  );
}

/** A session of this stage that the customer has paid. */
export function isOurPaidSession(
  session: { payment_status: string; metadata?: SessionMetadata },
  stage: AppStage,
): boolean {
  return session.payment_status === "paid" && isOurSession(session.metadata, stage);
}

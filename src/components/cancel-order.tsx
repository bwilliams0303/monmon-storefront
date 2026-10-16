"use client";

import { useActionState, useEffect, useState } from "react";
import {
  cancelGuestOrderAction,
  cancelOrderAction,
  type CancelOrderState,
} from "@/lib/orders/cancel-actions";
import { cancelWindowPassedText } from "@/lib/orders/cancel-window";

type Props = {
  /** Who is canceling: the signed-in owner (by order id) or a guest holding the order's private link (by token). */
  target: { kind: "account"; orderId: number } | { kind: "guest"; token: string };
  /** Time left by the database clock when the page was made. Counted down here so a wrong browser clock cannot matter. */
  remainingMs: number;
  /** "3:45 PM MDT" */
  untilText: string;
  /** "$59.50" */
  totalText: string;
};

const IDLE: CancelOrderState = { error: null, message: null };

/**
 * Cancel for a full refund, while the cancel window is open. Two steps (button, then a confirm),
 * and it hides itself the moment the deadline passes without a reload. That is only a courtesy:
 * the server refuses a cancel after the deadline no matter what this page shows.
 */
export function CancelOrder({ target, remainingMs, untilText, totalText }: Props) {
  const [expired, setExpired] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [state, formAction, pending] = useActionState(
    target.kind === "guest" ? cancelGuestOrderAction : cancelOrderAction,
    IDLE,
  );

  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), Math.max(0, remainingMs));
    return () => clearTimeout(timer);
  }, [remainingMs]);

  if (expired && !pending) {
    return <p className="card mt-6 text-small text-moss">{cancelWindowPassedText()}</p>;
  }

  return (
    <section aria-labelledby="cancel-order" className="card mt-6">
      <h2 id="cancel-order" className="heading-serif text-h4">
        Cancel this order
      </h2>
      <p className="mt-2 text-small text-moss">
        You can cancel this order for a full refund until {untilText}.
      </p>

      {confirming ? (
        <form action={formAction} className="mt-3">
          {target.kind === "guest" ? (
            <input type="hidden" name="token" value={target.token} />
          ) : (
            <input type="hidden" name="orderId" value={target.orderId} />
          )}
          <p className="text-small text-moss">
            This cancels the whole order and refunds {totalText} to your original payment method. It
            can&apos;t be undone.
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="submit" disabled={pending} aria-busy={pending} className="btn-primary">
              {pending ? "Canceling..." : `Yes, cancel and refund ${totalText}`}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => setConfirming(false)}
              className="btn-secondary"
            >
              Keep my order
            </button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="btn-secondary mt-3">
          Cancel order
        </button>
      )}

      <p role="alert" className="mt-2 min-h-5 text-small font-medium text-moss">
        {state.error}
      </p>
    </section>
  );
}

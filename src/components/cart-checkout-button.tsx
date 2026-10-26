"use client";

import { useActionState } from "react";
import { checkoutAction, type CheckoutState } from "@/lib/checkout/actions";

/**
 * Starts checkout. Sends nothing: the server reads the cart cookie itself.
 * On success the server redirects to Stripe's hosted page.
 */
export function CartCheckoutButton({ disabled }: { disabled: boolean }) {
  const [state, action, pending] = useActionState<CheckoutState>(checkoutAction, {
    error: null,
  });

  return (
    <form action={action}>
      <button
        type="submit"
        disabled={disabled || pending}
        aria-busy={pending}
        className="btn-primary w-full"
      >
        {pending ? "Starting checkout..." : "Checkout"}
      </button>
      <p role="alert" className="mt-3 min-h-5 text-small text-moss">
        {state.error}
      </p>
    </form>
  );
}

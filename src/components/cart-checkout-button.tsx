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
        className="w-full rounded-md bg-neutral-900 px-6 py-3 text-sm font-medium text-white hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:cursor-not-allowed disabled:bg-neutral-300 disabled:text-neutral-700"
      >
        {pending ? "Starting checkout..." : "Checkout"}
      </button>
      <p role="alert" className="mt-2 min-h-5 text-sm font-medium text-red-700">
        {state.error}
      </p>
    </form>
  );
}

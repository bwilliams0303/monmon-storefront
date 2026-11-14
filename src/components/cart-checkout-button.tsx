"use client";

import { useActionState } from "react";
import { useCartBusy } from "@/components/cart-pending";
import { checkoutAction } from "@/lib/checkout/actions";
import { IDLE, type ActionState } from "@/lib/forms/action-state";

/**
 * Starts checkout. Sends nothing: the server reads the cart cookie itself.
 * On success the server redirects to Stripe's hosted page.
 */
export function CartCheckoutButton({ disabled }: { disabled: boolean }) {
  const cartBusy = useCartBusy(); // an update the server has not confirmed yet
  const [state, action, pending] = useActionState<ActionState>(checkoutAction, IDLE);

  return (
    <form action={action}>
      <button
        type="submit"
        disabled={disabled || pending || cartBusy}
        aria-busy={pending}
        className="btn-primary w-full"
      >
        {pending ? "Starting checkout..." : "Checkout"}
      </button>
      <p role="alert" className="mt-3 min-h-5 text-small text-moss">
        {state.status === "error" ? state.message : null}
      </p>
    </form>
  );
}

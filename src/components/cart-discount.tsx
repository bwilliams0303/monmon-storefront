"use client";

import { useActionState } from "react";
import {
  applyDiscountAction,
  removeDiscountAction,
  type DiscountFormState,
} from "@/lib/cart/discount-actions";
import { IDLE } from "@/lib/forms/action-state";
import { DISCOUNT_CODE_MAX_LENGTH } from "@/lib/discounts/code";

/** Where a guest goes to sign in and come straight back to the cart. A plain link: /auth/login must not be prefetched. */
const SIGN_IN_HREF = `/auth/login?returnTo=${encodeURIComponent("/cart")}`;

export type AppliedDiscount = {
  code: string;
  /** "10% off" or "$5.00 off". */
  worth: string;
  /** Extra line shown with the code, e.g. what happens to credit left over; null for none. */
  note?: string | null;
  /** Why the code can't be used right now (signed out, used up, expired), or null when it is fine. */
  problem: string | null;
  /** The problem is "not signed in", so offer a Sign in link. */
  signIn?: boolean;
};

/**
 * The cart's "Discount code" box. With no code applied it is an Apply form; with one it shows the
 * code, what it is worth and a Remove button. The Stripe page has no code box, so this is the only
 * place to enter one.
 */
export function CartDiscount({ applied }: { applied: AppliedDiscount | null }) {
  const [state, action, pending] = useActionState<DiscountFormState, FormData>(applyDiscountAction, IDLE);
  const error = state.status === "error" ? state.message : null;

  if (applied) {
    return (
      <div>
        <p className="label-caps">Discount code</p>
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-moss">
            <span className="font-medium">{applied.code}</span>
            {applied.problem ? null : <span>: {applied.worth}</span>}
          </p>
          <form action={removeDiscountAction}>
            <button type="submit" className="link-caps inline-flex min-h-11 items-center px-1 text-stone">
              Remove
              <span className="sr-only"> discount code {applied.code}</span>
            </button>
          </form>
        </div>
        {applied.problem ? (
          <p role="alert" className="mt-2 bg-lemon-soft px-3 py-2 text-small text-moss">
            {applied.problem}{" "}
            {applied.signIn ? (
              <>
                <a href={SIGN_IN_HREF} className="text-olive underline underline-offset-4 hover:text-olive-deep">
                  Sign in
                </a>
                , or remove it to continue.
              </>
            ) : (
              "Remove it to continue."
            )}
          </p>
        ) : (
          <p className="mt-1 text-small text-stone">
            {applied.note ? <>{applied.note} </> : null}
            The final discount is confirmed at checkout, when we check the code again.
          </p>
        )}
      </div>
    );
  }

  const errorId = "discount-error";
  return (
    <form action={action} noValidate>
      <label htmlFor="discount-code" className="label-caps">
        Discount code
      </label>
      <div className="mt-2 flex gap-2">
        <input
          // Remount after an answer so the field shows what was typed (React clears forms after an action).
          key={state.code ?? ""}
          id="discount-code"
          name="code"
          type="text"
          defaultValue={state.code ?? ""}
          maxLength={DISCOUNT_CODE_MAX_LENGTH}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="input min-w-0 flex-1 uppercase"
        />
        <button type="submit" disabled={pending} aria-busy={pending} className="btn-secondary shrink-0">
          {pending ? "Applying..." : "Apply"}
        </button>
      </div>
      <p id={errorId} role="alert" className="mt-2 min-h-5 text-small text-moss">
        {error}
        {state.signIn ? (
          <>
            {" "}
            <a href={SIGN_IN_HREF} className="text-olive underline underline-offset-4 hover:text-olive-deep">
              Sign in
            </a>
          </>
        ) : null}
      </p>
    </form>
  );
}

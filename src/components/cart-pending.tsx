"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { formatPrice } from "@/lib/catalog/format";
import {
  addIntent,
  dropIntent,
  hasPendingIntents,
  intentFromForm,
  intentKey,
  optimisticLine,
  type CartIntent,
  type IntentMap,
} from "@/lib/cart/optimistic";

/**
 * Lets the cart page answer a click at once. Each Update and Remove form reports what it is
 * sending (`CartLineIntent`) while its server action runs; the edited line shows its new quantity
 * and own total, and a removed line disappears. Everything that depends on a server rule (the
 * order summary, free shipping, discounts, stock warnings) is not guessed: the summary shows as
 * busy and Checkout is off until the server's page arrives. The forms stay plain server-action
 * forms, so the page also works without JavaScript.
 */
type Pending = {
  intents: IntentMap;
  report: (intent: CartIntent) => void;
  clear: (key: string) => void;
};

const PendingContext = createContext<Pending>({ intents: {}, report: () => {}, clear: () => {} });

export function CartPendingProvider({ children }: { children: ReactNode }) {
  const [intents, setIntents] = useState<IntentMap>({});
  // report and clear stay the same function between renders, so the forms' effects don't re-run.
  const report = useCallback((intent: CartIntent) => setIntents((current) => addIntent(current, intent)), []);
  const clear = useCallback((key: string) => setIntents((current) => dropIntent(current, key)), []);
  const value = useMemo<Pending>(() => ({ intents, report, clear }), [intents, report, clear]);
  return <PendingContext value={value}>{children}</PendingContext>;
}

/** True while any cart update is waiting for the server. */
export function useCartBusy(): boolean {
  return hasPendingIntents(useContext(PendingContext).intents);
}

/**
 * Put inside an Update or Remove form. A layout effect, so the report is dropped in the same
 * commit that shows the server's page, with no frame of the guessed values.
 */
export function CartLineIntent({ kind }: { kind: CartIntent["kind"] }) {
  const { pending, data } = useFormStatus();
  const { report, clear } = useContext(PendingContext);
  useLayoutEffect(() => {
    if (!pending) return;
    const intent = intentFromForm(kind, data);
    if (!intent) return;
    report(intent);
    return () => clear(intentKey(intent));
  }, [pending, data, kind, report, clear]);
  return null;
}

/**
 * The list item of one cart line. A removed line is hidden at once (the class, not the hidden
 * attribute, because the item's own display class would win).
 */
export function CartLineItem({ variantId, children }: { variantId: number; children: ReactNode }) {
  const { intents } = useContext(PendingContext);
  const removed = `remove:${variantId}` in intents;
  return <li className={removed ? "hidden" : "flex gap-4 py-6 sm:gap-6"}>{children}</li>;
}

/**
 * The line's own total. A line whose total follows a server rule (the free bandana) keeps the
 * server's figure, shown muted while anything is pending.
 */
export function CartLineTotal({
  variantId,
  quantity,
  unitPriceCents,
  totalCents,
  guessTotal,
}: {
  variantId: number;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
  guessTotal: boolean;
}) {
  const { intents } = useContext(PendingContext);
  const view = optimisticLine({ variantId, quantity, unitPriceCents, guessTotal }, intents);
  const shown = view.lineTotalCents ?? totalCents;
  const unconfirmed = hasPendingIntents(intents) && view.lineTotalCents === null;
  return <p className={unconfirmed ? "text-stone" : "text-moss"}>{formatPrice(shown)}</p>;
}

/** The order summary's frame: busy while any update is pending (figures mute through the group class). */
export function CartSummaryFrame({ children, className }: { children: ReactNode; className: string }) {
  const busy = useCartBusy();
  return (
    <aside aria-labelledby="summary-heading" aria-busy={busy} className={`group/summary ${className}`}>
      {busy ? (
        <p role="status" className="sr-only">
          Updating...
        </p>
      ) : null}
      {children}
    </aside>
  );
}

/**
 * A server-owned money figure or sentence. While an update is pending it is replaced by
 * "Updating..." (muted, at the figure's right or left edge); the real content stays in place,
 * invisible, so nothing moves. The real content returns when the server's page arrives.
 */
export function CartFigure({
  children,
  align = "right",
  className = "",
}: {
  children: ReactNode;
  align?: "left" | "right";
  className?: string;
}) {
  const busy = useCartBusy();
  return (
    <span className={`relative ${align === "left" ? "block" : "inline-block"} ${className}`}>
      <span className={busy ? "invisible" : undefined}>{children}</span>
      {busy ? (
        <span aria-hidden="true" className={`absolute top-0 whitespace-nowrap text-stone ${align === "right" ? "right-0" : "left-0"}`}>
          Updating...
        </span>
      ) : null}
    </span>
  );
}

/** Mutes the free bandana messages (children use `group-aria-busy/bandana:text-stone`) while an update is pending. */
export function CartBandanaFrame({ children }: { children: ReactNode }) {
  return (
    <div aria-busy={useCartBusy()} className="group/bandana">
      {children}
    </div>
  );
}

"use client";

import { useActionState, useMemo, useState } from "react";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/components/admin/catalog/styles";
import type { AdminActionState } from "@/lib/admin/orders/actions";
import { formatPrice } from "@/lib/catalog/format";
import {
  ReturnAmountError,
  computeReturnAmounts,
  returnableQuantity,
  type AmountOrder,
} from "@/lib/returns/amounts";
import {
  RETURN_REASONS,
  RETURN_REASON_LABELS,
  RETURN_RESOLUTION_LABELS,
  isOurMistake,
  type ReturnReason,
  type ReturnResolution,
} from "@/lib/returns/reasons";

const initial: AdminActionState = { error: null, message: null };

export type ReturnFormLine = {
  id: number;
  productName: string;
  variantLabel: string;
  sku: string;
  unitPriceCents: number;
  quantity: number;
  /** False for a sale item the order's discount code skipped. */
  discountApplies: boolean;
  /** Units already in a return (including one that is not finished). */
  returned: number;
};

/**
 * The "Record a return" form. Two steps: fill it in, then a review panel that says exactly what
 * will happen and what it is worth, with a Confirm button. The amount shown comes from the same
 * function the server uses, and the server works it out again before anything is saved.
 */
export function ReturnForm(props: ReturnFormProps) {
  // Bumping the key starts a fresh, empty form after a return went through.
  const [generation, setGeneration] = useState(0);
  return <ReturnFormSteps key={generation} {...props} onAnother={() => setGeneration((g) => g + 1)} />;
}

type ReturnFormProps = {
  action: (state: AdminActionState, formData: FormData) => Promise<AdminActionState>;
  orderId: number;
  /** Made fresh each time the page renders, so a double submit is recognised as one return. */
  requestId: string;
  order: AmountOrder;
  lines: ReturnFormLine[];
  alreadyPaidBackCents: number;
  shippingRefunded: boolean;
  customerEmail: string;
};

function ReturnFormSteps({
  action,
  orderId,
  requestId,
  order,
  lines,
  alreadyPaidBackCents,
  shippingRefunded,
  customerEmail,
  onAnother,
}: ReturnFormProps & { onAnother: () => void }) {
  const [state, formAction, pending] = useActionState(action, initial);
  const [step, setStep] = useState<"fill" | "review">("fill");
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [reason, setReason] = useState<ReturnReason>("changed_mind");
  const [resolution, setResolution] = useState<ReturnResolution>("store_credit");
  const [unworn, setUnworn] = useState(false);
  const [restock, setRestock] = useState(true);
  const [refundShipping, setRefundShipping] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const ourMistake = isOurMistake(reason);
  const effectiveResolution: ReturnResolution = ourMistake ? resolution : "store_credit";
  const wantsShipping = effectiveResolution === "card_refund" && refundShipping && !shippingRefunded;

  const selectionOf = (chosen: Record<number, number>) =>
    lines
      .map((line) => ({ orderItemId: line.id, quantity: chosen[line.id] ?? 0 }))
      .filter((s) => s.quantity > 0);
  const selection = selectionOf(quantities);

  const preview = useMemo(() => {
    const picked = selectionOf(quantities);
    if (picked.length === 0) return null;
    try {
      return computeReturnAmounts({
        order,
        lines: lines.map((l) => ({
          id: l.id,
          unitPriceCents: l.unitPriceCents,
          quantity: l.quantity,
          alreadyReturned: l.returned,
          discountApplies: l.discountApplies,
        })),
        selection: picked,
        refundShipping: wantsShipping,
        shippingAlreadyRefunded: shippingRefunded,
        alreadyPaidBackCents,
      });
    } catch (error) {
      if (error instanceof ReturnAmountError) return null;
      throw error;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quantities, wantsShipping, order, lines, shippingRefunded, alreadyPaidBackCents]);

  function chooseReason(next: ReturnReason) {
    setReason(next);
    setRestock(next === "changed_mind"); // damaged items usually can't be resold
    if (!isOurMistake(next)) {
      setResolution("store_credit");
      setRefundShipping(false);
    }
  }

  function review() {
    if (selection.length === 0) return setProblem("Choose at least one item to return.");
    if (reason === "changed_mind" && !unworn) {
      return setProblem("Tick the box to confirm the items are unworn, unwashed and still have their tags.");
    }
    if (!preview) return setProblem("Those quantities can't be returned.");
    if (preview.totalCents <= 0) return setProblem("There is nothing to give back for these items.");
    setProblem(null);
    setStep("review");
  }

  const returnable = lines.filter((l) => returnableQuantity({ quantity: l.quantity, alreadyReturned: l.returned }) > 0);
  if (returnable.length === 0) {
    return <p className="mt-3 text-sm text-ink-900">Every item on this order is already in a return.</p>;
  }

  const chosenText = selection
    .map((s) => {
      const line = lines.find((l) => l.id === s.orderItemId);
      return `${s.quantity} x ${line?.productName ?? "item"} (${line?.variantLabel ?? ""})`;
    })
    .join(", ");

  if (state.message) {
    return (
      <div className="mt-3">
        <p role="status" className="text-sm font-medium text-green-800">
          {state.message}
        </p>
        <button type="button" onClick={onAnother} className={`${secondaryButtonClass} mt-3`}>
          Record another return
        </button>
      </div>
    );
  }

  return (
    <form action={formAction} className="mt-3">
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="requestId" value={requestId} />

      {/* Kept in the page (just hidden) during the review step so every field is still sent. */}
      <div hidden={step === "review"} className="space-y-5">
        <fieldset>
          <legend className="text-sm font-medium text-ink-900">1. Which items are coming back?</legend>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {lines.map((line) => {
              const left = returnableQuantity({ quantity: line.quantity, alreadyReturned: line.returned });
              return (
                <li key={line.id} className="flex items-center justify-between gap-4 py-2 text-sm">
                  <label htmlFor={`qty_${line.id}`} className="min-w-0">
                    <span className="block font-medium text-ink-900">{line.productName}</span>
                    <span className="block text-ink-600">
                      {line.variantLabel} &middot; {formatPrice(line.unitPriceCents)} each &middot; bought{" "}
                      {line.quantity}
                      {line.returned > 0 ? `, ${line.returned} already returned` : ""}
                    </span>
                  </label>
                  <span className="flex shrink-0 items-center gap-2">
                    <input
                      id={`qty_${line.id}`}
                      name={`qty_${line.id}`}
                      type="number"
                      min={0}
                      max={left}
                      step={1}
                      inputMode="numeric"
                      disabled={left === 0}
                      value={left === 0 ? 0 : (quantities[line.id] ?? 0)}
                      onChange={(event) =>
                        setQuantities((q) => ({
                          ...q,
                          [line.id]: Math.max(0, Math.min(left, Math.floor(Number(event.target.value) || 0))),
                        }))
                      }
                      className={`${inputClass} w-20`}
                    />
                    <span className="text-ink-600">of {left}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </fieldset>

        <div>
          <label htmlFor="reason" className="block text-sm font-medium text-ink-900">
            2. Why are they coming back?
          </label>
          <select
            id="reason"
            name="reason"
            value={reason}
            onChange={(event) => chooseReason(event.target.value as ReturnReason)}
            className={`${inputClass} mt-1 max-w-sm`}
          >
            {RETURN_REASONS.map((value) => (
              <option key={value} value={value}>
                {RETURN_REASON_LABELS[value]}
              </option>
            ))}
          </select>
          {reason === "changed_mind" ? (
            <label className="mt-3 flex items-start gap-2 text-sm text-ink-900">
              <input
                type="checkbox"
                name="unworn"
                checked={unworn}
                onChange={(event) => setUnworn(event.target.checked)}
                className="mt-1"
              />
              <span>Unworn, unwashed, tags attached. I have checked the items.</span>
            </label>
          ) : null}
        </div>

        <fieldset>
          <legend className="text-sm font-medium text-ink-900">3. What does the customer get?</legend>
          {ourMistake ? (
            <div className="mt-2 space-y-2 text-sm text-ink-900">
              {(["store_credit", "card_refund"] as const).map((value) => (
                <label key={value} className="flex items-start gap-2">
                  <input
                    type="radio"
                    name="resolution"
                    value={value}
                    checked={resolution === value}
                    onChange={() => setResolution(value)}
                    className="mt-1"
                  />
                  <span>
                    {RETURN_RESOLUTION_LABELS[value]}
                    {value === "card_refund" ? " (money back to their card; this avoids a chargeback)" : " (a one-time code by email)"}
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <>
              <input type="hidden" name="resolution" value="store_credit" />
              <p className="mt-2 text-sm text-ink-900">
                Store credit: a one-time code by email. Only our own mistakes (damaged or wrong item) can be
                refunded to the card.
              </p>
            </>
          )}
          {effectiveResolution === "card_refund" ? (
            shippingRefunded ? (
              <p className="mt-2 text-sm text-ink-600">The original shipping was already paid back on an earlier return.</p>
            ) : (
              <label className="mt-3 flex items-start gap-2 text-sm text-ink-900">
                <input
                  type="checkbox"
                  name="refundShipping"
                  checked={refundShipping}
                  onChange={(event) => setRefundShipping(event.target.checked)}
                  className="mt-1"
                />
                <span>Also refund the original shipping ({formatPrice(order.shippingCents)} plus its tax)</span>
              </label>
            )
          ) : null}
        </fieldset>

        <label className="flex items-start gap-2 text-sm text-ink-900">
          <input
            type="checkbox"
            name="restock"
            checked={restock}
            onChange={(event) => setRestock(event.target.checked)}
            className="mt-1"
          />
          <span>Put these items back in stock</span>
        </label>

        <div>
          <label htmlFor="note" className="block text-sm font-medium text-ink-900">
            Note for us (optional, the customer does not see it)
          </label>
          <input id="note" name="note" maxLength={500} className={`${inputClass} mt-1 max-w-lg`} />
        </div>

        <div className="rounded-md bg-cream-300 p-3 text-sm text-ink-900" aria-live="polite">
          {preview ? (
            <>
              <p className="font-semibold">
                {effectiveResolution === "store_credit" ? "Store credit" : "Refund to card"}: {formatPrice(preview.totalCents)}
              </p>
              <p className="mt-1 text-ink-600">
                Items {formatPrice(preview.itemCents)}
                {preview.discountCents > 0 ? `, discount -${formatPrice(preview.discountCents)}` : ""}, tax{" "}
                {formatPrice(preview.taxCents)}
                {preview.shippingCents > 0 ? `, shipping ${formatPrice(preview.shippingCents)}` : ", no shipping"}.
                {preview.capped ? " Lowered to what is left of the payment." : ""}
              </p>
            </>
          ) : (
            <p className="text-ink-600">Choose the items to see the amount.</p>
          )}
        </div>

        {problem ? (
          <p role="alert" className="text-sm font-medium text-red-700">
            {problem}
          </p>
        ) : null}
        <button type="button" onClick={review} className={secondaryButtonClass}>
          Review return
        </button>
      </div>

      {step === "review" && preview ? (
        <div className="space-y-4" role="group" aria-label="Review the return">
          <div className="rounded-md border border-amber-400 bg-amber-50 p-4 text-sm text-ink-900">
            <p className="font-semibold">Please check before you confirm</p>
            <p className="mt-2">
              {effectiveResolution === "store_credit"
                ? `Give ${customerEmail} ${formatPrice(preview.totalCents)} of store credit. They get a one-time code by email.`
                : `Refund ${formatPrice(preview.totalCents)} to ${customerEmail}'s card${preview.shippingCents > 0 ? ", including the original shipping" : ""}. They get an email.`}
            </p>
            <p className="mt-2">For: {chosenText}.</p>
            <p className="mt-2">{restock ? "These items go back in stock." : "These items do NOT go back in stock."}</p>
            <p className="mt-2 font-medium">This can&apos;t be undone.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => setStep("fill")} disabled={pending} className={secondaryButtonClass}>
              Go back
            </button>
            <button type="submit" disabled={pending} aria-busy={pending} className={primaryButtonClass}>
              {pending ? "Saving..." : effectiveResolution === "store_credit" ? "Confirm and send store credit" : "Confirm and refund"}
            </button>
          </div>
        </div>
      ) : null}

      <p
        role={state.error ? "alert" : "status"}
        className={`mt-2 text-sm font-medium ${state.error ? "text-red-700" : "text-green-800"}`}
      >
        {state.error ?? state.message}
      </p>
    </form>
  );
}

"use client";

import { useActionState } from "react";
import { setActualWeightAction, type AdminActionState } from "@/lib/admin/orders/actions";

const initial: AdminActionState = { error: null, message: null };

const save =
  "rounded-md border border-line bg-cream-100 px-4 py-2 text-sm font-medium text-ink-900 hover:bg-cream-300 disabled:cursor-not-allowed disabled:text-ink-600";
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-700";

/**
 * The "Actual weight (oz)" field on the order page: Save, and Clear when one is saved. One form, so the
 * message under the buttons always describes the last thing that happened.
 */
export function ActualWeightForm({ orderId, weightOz }: { orderId: number; weightOz: number | null }) {
  const [state, formAction, pending] = useActionState(setActualWeightAction, initial);

  return (
    <form action={formAction}>
      <input type="hidden" name="orderId" value={orderId} />
      <label htmlFor="weightOz" className="block text-sm font-medium text-ink-900">
        Actual weight (oz)
      </label>
      <input
        id="weightOz"
        name="weightOz"
        inputMode="decimal"
        maxLength={8}
        // A new key after each save or clear shows what is stored, and a failed save keeps what was typed.
        key={weightOz ?? "none"}
        defaultValue={weightOz ?? undefined}
        aria-describedby="weightOz-hint"
        className="mb-1 mt-1 block w-40 rounded-md border border-line bg-cream-100 px-3 py-2 text-base"
      />
      <p id="weightOz-hint" className="mb-3 text-xs text-ink-600">
        Optional. The whole packed parcel on a scale. Leave it blank to use the calculated weight.
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={pending} className={`${save} ${focus}`}>
          {pending ? "Saving..." : "Save weight"}
        </button>
        {weightOz !== null ? (
          <button
            type="submit"
            name="clear"
            value="1"
            formNoValidate
            disabled={pending}
            className={`${save} ${focus}`}
          >
            Clear weight
          </button>
        ) : null}
      </div>
      <p
        role={state.error ? "alert" : "status"}
        className={`mt-2 text-sm font-medium ${state.error ? "text-red-700" : "text-green-800"}`}
      >
        {state.error ?? state.message}
      </p>
    </form>
  );
}

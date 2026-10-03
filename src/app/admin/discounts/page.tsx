import { ActionForm, Field, SubmitButton } from "@/components/admin/catalog/action-form";
import { cardClass, inputClass } from "@/components/admin/catalog/styles";
import { formatPrice } from "@/lib/catalog/format";
import { createDiscountAction, deactivateDiscountAction } from "@/lib/admin/discounts/actions";
import { listDiscounts, type DiscountRow } from "@/lib/admin/discounts/service";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { getStripe } from "@/lib/stripe";

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "America/Denver",
});

function describe(row: DiscountRow): string {
  return row.percentOff !== null ? `${row.percentOff}% off` : `${formatPrice(row.amountOffCents ?? 0)} off`;
}

function stateOf(row: DiscountRow): string {
  if (!row.active) return "Off";
  if (row.expired) return "Expired";
  return "On";
}

export default async function AdminDiscountsPage() {
  await requireAdmin("/admin/discounts");
  const rows = await listDiscounts({ db: getDb(), stripe: getStripe() });

  return (
    <div className="max-w-4xl space-y-10">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">Discount codes</h1>
        <p className="mt-2 text-neutral-700">
          Customers type a code at checkout. Codes are kept in Stripe, so switching one off here stops it
          working right away.
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="text-neutral-700">No discount codes yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-300 text-neutral-700">
                <th scope="col" className="py-2 pr-3 font-medium">Code</th>
                <th scope="col" className="py-2 pr-3 font-medium">Discount</th>
                <th scope="col" className="py-2 pr-3 font-medium">State</th>
                <th scope="col" className="py-2 pr-3 font-medium">Expires</th>
                <th scope="col" className="py-2 pr-3 font-medium">Used</th>
                <th scope="col" className="py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-neutral-200 align-top">
                  <td className="py-2 pr-3 font-mono font-medium">{row.code}</td>
                  <td className="py-2 pr-3">{describe(row)}</td>
                  <td className="py-2 pr-3">{stateOf(row)}</td>
                  <td className="py-2 pr-3">{row.expiresAt ? dateFormat.format(row.expiresAt) : "Never"}</td>
                  <td className="py-2 pr-3 tabular-nums">
                    {row.timesRedeemed ?? "?"}
                    {row.maxRedemptions !== null ? ` of ${row.maxRedemptions}` : ""}
                  </td>
                  <td className="py-2">
                    {row.active ? (
                      <ActionForm action={deactivateDiscountAction}>
                        <input type="hidden" name="discountId" value={row.id} />
                        <SubmitButton
                          variant="secondary"
                          pendingLabel="Switching off..."
                          confirm={`Switch off ${row.code}? Customers won't be able to use it anymore.`}
                        >
                          Switch off
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section aria-labelledby="new-discount" className={cardClass}>
        <h2 id="new-discount" className="mb-3 text-lg font-semibold text-neutral-900">
          Create a code
        </h2>
        <ActionForm action={createDiscountAction} resetOnSuccess className="space-y-4">
          <Field label="Code" name="code" hint="Letters and numbers only, like SPRING10. Customers can type it in any case.">
            <input name="code" required maxLength={20} className={`${inputClass} uppercase`} />
          </Field>
          <fieldset>
            <legend className="text-sm font-medium text-neutral-900">What does it take off?</legend>
            <div className="mt-2 flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" name="kind" value="percent" defaultChecked /> A percent of the order
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="kind" value="amount" /> A dollar amount
              </label>
            </div>
          </fieldset>
          <Field label="How much?" name="value" hint="For percent, a number from 1 to 100. For dollars, like 5.00.">
            <input name="value" required inputMode="decimal" className={inputClass} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Last day it works (optional)" name="expires" hint="Works until the end of that day, Mountain Time.">
              <input name="expires" type="date" className={inputClass} />
            </Field>
            <Field label="Most times it can be used (optional)" name="maxRedemptions" hint="Leave blank for no limit.">
              <input name="maxRedemptions" inputMode="numeric" className={inputClass} />
            </Field>
          </div>
          <SubmitButton pendingLabel="Creating...">Create code</SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}

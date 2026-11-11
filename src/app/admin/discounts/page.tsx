import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Field, SubmitButton } from "@/components/admin/catalog/action-form";
import { cardClass, inputClass, linkClass, secondaryButtonClass } from "@/components/admin/catalog/styles";
import { centsToInput } from "@/lib/admin/catalog/parse";
import { formatPrice } from "@/lib/catalog/format";
import {
  createDiscountAction,
  deactivateDiscountAction,
  reactivateDiscountAction,
  turnOffOneTimeCodeAction,
  updateThankYouOfferAction,
} from "@/lib/admin/discounts/actions";
import { listOneTimeCodes, type OneTimeRow } from "@/lib/admin/discounts/one-time";
import { oneTimeListQuerySchema, THANK_YOU_MAX_DAYS, THANK_YOU_MIN_DAYS } from "@/lib/admin/discounts/parse";
import { listDiscounts, type DiscountRow } from "@/lib/admin/discounts/service";
import { canTurnOff, oneTimeState } from "@/lib/admin/discounts/status";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { getThankYouOffer } from "@/lib/discounts/one-time";
import { orderNumber } from "@/lib/orders/display";

export const metadata: Metadata = { title: "Discount codes" };

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "America/Denver",
});
const dateTimeFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Denver",
});

function describe(row: { percentOff: number | null; amountOffCents: number | null }): string {
  return row.percentOff !== null ? `${row.percentOff}% off` : `${formatPrice(row.amountOffCents ?? 0)} off`;
}

function promoState(row: DiscountRow): string {
  if (!row.active) return "Off";
  if (row.expired) return "Expired";
  return "On";
}

const headCell = "py-2 pr-3 font-medium";
const h2Class = "mb-3 text-lg font-semibold text-ink-900";

function OneTimeStatus({ row }: { row: OneTimeRow }) {
  const state = oneTimeState(row, row.usedOnOrderId, new Date());
  switch (state.kind) {
    case "waiting":
      return <>Waiting to start{row.activatesAt ? ` (${dateTimeFormat.format(row.activatesAt)})` : ""}</>;
    case "active":
      return <>Active</>;
    case "used":
      return (
        <>
          Used on{" "}
          <Link href={`/admin/orders/${state.orderId}`} className={linkClass}>
            {orderNumber({ id: state.orderId })}
          </Link>
        </>
      );
    case "expired":
      return <>Expired</>;
    case "setting-up":
      return <>Being set up</>;
    case "off":
      return <>Off{state.reason ? `: ${state.reason}` : ""}</>;
  }
}

function pageHref(q: string, page: number) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return `/admin/discounts${query ? `?${query}` : ""}#one-time-codes`;
}

export default async function AdminDiscountsPage(props: PageProps<"/admin/discounts">) {
  await requireAdmin("/admin/discounts");
  const raw = await props.searchParams;
  const { q, page } = oneTimeListQuerySchema.parse({
    q: typeof raw.q === "string" ? raw.q : undefined,
    page: typeof raw.page === "string" ? raw.page : undefined,
  });

  const db = getDb();
  const [offer, promos, oneTime] = await Promise.all([
    getThankYouOffer(db),
    listDiscounts({ db }),
    listOneTimeCodes(db, q, page),
  ]);

  return (
    <div className="max-w-5xl space-y-12">
      <div>
        <h1 className="heading-serif text-3xl">Discount codes</h1>
        <p className="mt-2 text-ink-600">
          Customers enter a code in their cart, and every code is checked again at checkout. Switching one
          off here stops it working right away. A code made only in the Stripe Dashboard won&apos;t work:
          create it here.
        </p>
      </div>

      <section aria-labelledby="thank-you" className={cardClass}>
        <h2 id="thank-you" className={h2Class}>
          Thank-you code in order emails
        </h2>
        <p className="mb-4 text-sm text-ink-900">
          {offer?.enabled
            ? `Every order gets its own one-time code for ${describe(offer)}, valid ${offer.validDays} days. It starts working 1 hour after the order, and never if the order is canceled.`
            : "Orders aren't getting a thank-you code right now. Turn it on below."}
        </p>
        <ActionForm action={updateThankYouOfferAction} className="space-y-4">
          <label className="flex items-center gap-2 text-sm font-medium text-ink-900">
            <input type="checkbox" name="enabled" defaultChecked={offer?.enabled ?? true} />
            Give every order a thank-you code
          </label>
          <fieldset>
            <legend className="text-sm font-medium text-ink-900">What does it take off?</legend>
            <div className="mt-2 flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" name="kind" value="percent" defaultChecked={offer?.amountOffCents == null} /> A percent of the order
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="kind" value="amount" defaultChecked={offer?.amountOffCents != null} /> A dollar amount
              </label>
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="How much?" name="value" hint="For percent, a number from 1 to 100. For dollars, like 5.00.">
              <input
                name="value"
                required
                inputMode="decimal"
                defaultValue={offer?.amountOffCents != null ? centsToInput(offer.amountOffCents) : String(offer?.percentOff ?? 10)}
                className={inputClass}
              />
            </Field>
            <Field
              label="Days it can be used"
              name="validDays"
              hint={`From when it starts working. ${THANK_YOU_MIN_DAYS} to ${THANK_YOU_MAX_DAYS} days.`}
            >
              <input name="validDays" required inputMode="numeric" defaultValue={offer?.validDays ?? 60} className={inputClass} />
            </Field>
          </div>
          <p className="text-xs text-ink-600">
            Changing the amount only affects codes made from now on. Codes already sent keep their own.
          </p>
          <SubmitButton pendingLabel="Saving...">Save</SubmitButton>
        </ActionForm>
      </section>

      <section aria-labelledby="promo-codes">
        <h2 id="promo-codes" className={h2Class}>
          Promo codes
        </h2>
        <p className="mb-3 text-sm text-ink-600">Shared codes you hand out, like SUMMER20. Signed-in customers can use each one once.</p>
        {promos.length === 0 ? (
          <p className="text-ink-600">No promo codes yet.</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-ink-600">
                  <th scope="col" className={headCell}>Code</th>
                  <th scope="col" className={headCell}>Discount</th>
                  <th scope="col" className={headCell}>Status</th>
                  <th scope="col" className={headCell}>Expires</th>
                  <th scope="col" className={headCell}>Times used</th>
                  <th scope="col" className="py-2 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {promos.map((row) => (
                  <tr key={row.id} className="border-b border-line align-top">
                    <td className="py-2 pr-3 font-mono font-medium">{row.code}</td>
                    <td className="py-2 pr-3">{describe(row)}</td>
                    <td className="py-2 pr-3">{promoState(row)}</td>
                    <td className="py-2 pr-3">{row.expiresAt ? dateFormat.format(row.expiresAt) : "Never"}</td>
                    <td className="py-2 pr-3 tabular-nums">
                      {row.timesUsed}
                      {row.maxRedemptions !== null ? ` of ${row.maxRedemptions}` : ""}
                    </td>
                    <td className="py-2">
                      {row.active ? (
                        <ActionForm action={deactivateDiscountAction}>
                          <input type="hidden" name="discountId" value={row.id} />
                          <SubmitButton
                            variant="secondary"
                            pendingLabel="Turning off..."
                            confirm={`Turn off ${row.code}? Customers won't be able to use it anymore.`}
                          >
                            Turn off
                          </SubmitButton>
                        </ActionForm>
                      ) : (
                        <ActionForm action={reactivateDiscountAction}>
                          <input type="hidden" name="discountId" value={row.id} />
                          <SubmitButton variant="secondary" pendingLabel="Turning on...">
                            Turn back on
                          </SubmitButton>
                        </ActionForm>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div aria-labelledby="new-discount" role="group" className={`${cardClass} mt-6`}>
          <h3 id="new-discount" className="mb-3 text-base font-semibold text-ink-900">
            Create a promo code
          </h3>
          <p className="mb-3 text-sm text-ink-600">
            Customers must be signed in to use a promo code, and each account can use it once. Codes
            never take money off items that are on sale; store credit codes are the one exception.
          </p>
          <ActionForm action={createDiscountAction} resetOnSuccess className="space-y-4">
            <Field label="Code" name="code" hint="Letters and numbers only, like SPRING10. Customers can type it in any case.">
              <input name="code" required maxLength={20} className={`${inputClass} uppercase`} />
            </Field>
            <fieldset>
              <legend className="text-sm font-medium text-ink-900">What does it take off?</legend>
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
        </div>
      </section>

      <section aria-labelledby="one-time-codes">
        <h2 id="one-time-codes" className={h2Class}>
          One-time codes
        </h2>
        <p className="mb-3 text-sm text-ink-600">
          Thank-you codes and store credit. Each one works once. Search by code or by order number, like MM-123.
        </p>
        <form method="get" action="/admin/discounts" role="search" className="mb-4 flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="code-search">
            Search by code or order number
          </label>
          <input
            id="code-search"
            name="q"
            defaultValue={q}
            maxLength={60}
            placeholder="Code or order number"
            className={`${inputClass} max-w-xs`}
          />
          <button type="submit" className={secondaryButtonClass}>
            Search
          </button>
          {q ? (
            <Link href="/admin/discounts#one-time-codes" className={linkClass}>
              Clear
            </Link>
          ) : null}
        </form>

        {oneTime.rows.length === 0 ? (
          <p className="text-ink-600">{q ? "No codes match that search." : "No one-time codes yet."}</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-ink-600">
                  <th scope="col" className={headCell}>Code</th>
                  <th scope="col" className={headCell}>Type</th>
                  <th scope="col" className={headCell}>Issued for order</th>
                  <th scope="col" className={headCell}>Value</th>
                  <th scope="col" className={headCell}>Status</th>
                  <th scope="col" className="py-2 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {oneTime.rows.map((row) => {
                  const state = oneTimeState(row, row.usedOnOrderId, new Date());
                  return (
                    <tr key={row.id} className="border-b border-line align-top">
                      <td className="py-2 pr-3 font-mono font-medium">{row.code}</td>
                      <td className="py-2 pr-3">{row.kind === "store_credit" ? "Store credit" : "Thank-you"}</td>
                      <td className="py-2 pr-3">
                        {row.sourceOrderId !== null ? (
                          <Link href={`/admin/orders/${row.sourceOrderId}`} className={linkClass}>
                            {orderNumber({ id: row.sourceOrderId })}
                          </Link>
                        ) : (
                          "None"
                        )}
                      </td>
                      <td className="py-2 pr-3">{describe(row)}</td>
                      <td className="py-2 pr-3">
                        <OneTimeStatus row={row} />
                      </td>
                      <td className="py-2">
                        {canTurnOff(state) ? (
                          <ActionForm action={turnOffOneTimeCodeAction}>
                            <input type="hidden" name="discountId" value={row.id} />
                            <SubmitButton
                              variant="secondary"
                              pendingLabel="Turning off..."
                              confirm={`Turn off ${row.code}? Nobody will be able to use it.`}
                            >
                              Turn off
                            </SubmitButton>
                          </ActionForm>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-4 flex justify-between text-sm">
          {page > 1 ? (
            <Link href={pageHref(q, page - 1)} className={linkClass}>
              Newer codes
            </Link>
          ) : (
            <span />
          )}
          {oneTime.hasNext ? (
            <Link href={pageHref(q, page + 1)} className={linkClass}>
              Older codes
            </Link>
          ) : null}
        </div>
      </section>
    </div>
  );
}

import type { Metadata } from "next";
import { ActionForm, Field, SubmitButton } from "@/components/admin/catalog/action-form";
import { cardClass, inputClass, linkClass } from "@/components/admin/catalog/styles";
import { removeSubscriberAction } from "@/lib/admin/subscribers/actions";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { countWaiting } from "@/lib/newsletter/outbox";

export const metadata: Metadata = { title: "Subscribers" };

export default async function AdminSubscribersPage() {
  await requireAdmin("/admin/subscribers");
  const waiting = await countWaiting(getDb());

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <h1 className="heading-serif text-3xl">Subscribers</h1>
        <p className="mt-2 text-ink-600">
          Everyone who joins the newsletter, from the website or by making an account, is kept in Klaviyo. See the
          list, send emails and download it there:{" "}
          <a href="https://www.klaviyo.com/lists" target="_blank" rel="noreferrer" className={linkClass}>
            open your lists in Klaviyo
          </a>
          .
        </p>
        {waiting > 0 ? (
          <p role="status" className="mt-3 text-sm font-medium text-ink-900">
            {waiting} {waiting === 1 ? "signup is" : "signups are"} waiting to be sent to Klaviyo. This fixes itself;
            the site keeps trying every minute.
          </p>
        ) : null}
      </div>

      <section aria-labelledby="remove-heading" className={cardClass}>
        <h2 id="remove-heading" className="text-lg font-medium text-ink-900">
          Remove someone from the newsletter
        </h2>
        <p className="mt-1 mb-4 text-sm text-ink-600">
          Use this when a customer asks you to delete their account, or to stop the emails. They won&apos;t get any more
          marketing emails.
        </p>
        <ActionForm action={removeSubscriberAction} resetOnSuccess className="space-y-4">
          <Field label="Their email address" name="email">
            <input name="email" type="email" required autoComplete="off" className={inputClass} />
          </Field>
          <SubmitButton pendingLabel="Removing..." confirm="Remove this address from the newsletter?">
            Remove from newsletter
          </SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}

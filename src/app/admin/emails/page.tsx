import type { Metadata } from "next";
import { desc } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb, orders } from "@/lib/db";
import { buildEmailPreviews } from "@/lib/email/preview";
import { orderNumber } from "@/lib/email/templates";
import { getOrderView } from "@/lib/orders/view";

export const metadata: Metadata = { title: "Email previews" };

export default async function AdminEmailsPage() {
  await requireAdmin("/admin/emails");
  const db = getDb();
  const [newest] = await db
    .select({ id: orders.id })
    .from(orders)
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(1);
  const view = newest ? await getOrderView(db, newest.id) : null;
  const { previews, source } = buildEmailPreviews(view);

  return (
    <div className="max-w-4xl space-y-10">
      <div>
        <h1 className="heading-serif text-3xl">Emails</h1>
        <p className="mt-2 text-ink-600">
          This is what customers receive. Nothing is sent from this page.{" "}
          {source === "order" && view
            ? `The examples use your newest order, ${orderNumber(view.order)}.`
            : "There are no orders yet, so the examples use made-up details."}{" "}
          The shipped email uses a made-up tracking number until the order has a real one.
        </p>
      </div>

      {previews.map(({ id, name, email }) => (
        <section key={id} aria-labelledby={`email-${id}`}>
          <h2 id={`email-${id}`} className="heading-serif text-2xl">
            {name}
          </h2>
          <p className="mt-1 text-sm text-ink-600">
            Subject: <span className="text-ink-900">{email.subject}</span>
          </p>
          <p className="text-sm text-ink-600">
            To: <span className="text-ink-900">{email.to}</span>
          </p>
          {/*
            Sandboxed without allow-scripts, so nothing in the email can run. allow-same-origin only
            lets the site's CSP (img-src 'self') match, so the logo loads like it will in an inbox.
          */}
          <iframe
            title={`${name} (preview)`}
            srcDoc={email.html}
            sandbox="allow-same-origin"
            className="mt-3 h-[720px] w-full border border-line bg-white"
          />
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-ink-900 underline underline-offset-4">
              Plain-text version
            </summary>
            <pre className="mt-2 overflow-x-auto whitespace-pre-wrap border border-line bg-cream-200 p-4 text-sm text-ink-900">
              {email.text}
            </pre>
          </details>
        </section>
      ))}
    </div>
  );
}

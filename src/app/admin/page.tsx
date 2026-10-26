import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/dal";
import { dashboardCounts } from "@/lib/admin/orders/queries";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Dashboard" };

export default async function AdminPage() {
  await requireAdmin();
  const counts = await dashboardCounts(getDb());

  const cards = [
    { label: "Needs attention", count: counts.needsAttention, href: "/admin/orders?filter=attention", urgent: counts.needsAttention > 0 },
    { label: "To ship (unfulfilled and paid)", count: counts.toShip, href: "/admin/orders?filter=to-ship", urgent: false },
    { label: "Shipped in the last 7 days", count: counts.shippedLastWeek, href: "/admin/orders?filter=shipped", urgent: false },
  ];

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="heading-serif text-3xl">Orders at a glance</h1>
      <ul className="mt-6 grid gap-4 sm:grid-cols-3">
        {cards.map((card) => (
          <li key={card.label}>
            <Link
              href={card.href}
              className={`block rounded-lg border p-4 hover:bg-cream-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-700 ${
                card.urgent ? "border-red-700" : "border-line"
              }`}
            >
              <span className="block text-3xl font-semibold text-ink-900">{card.count}</span>
              <span className="mt-1 block text-sm text-ink-600">{card.label}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-sm text-ink-600">
        <Link href="/admin/orders" className="underline hover:text-ink-900">
          All orders
        </Link>
        {" · "}
        <Link href="/admin/packages" className="underline hover:text-ink-900">
          Package sizes
        </Link>
      </p>
    </div>
  );
}

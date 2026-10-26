import type { Metadata } from "next";
import { secondaryButtonClass } from "@/components/admin/catalog/styles";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { listSignups } from "@/lib/newsletter/service";

export const metadata: Metadata = { title: "Subscribers" };

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Denver",
});

export default async function AdminSubscribersPage() {
  await requireAdmin("/admin/subscribers");
  const rows = await listSignups(getDb());

  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="heading-serif text-3xl">Subscribers</h1>
          <p className="mt-2 text-ink-600">
            People who joined the list from the website, newest first. Nothing is sent from here.
          </p>
        </div>
        {/* A plain link (not next/link): the response is a file download. */}
        <a href="/admin/subscribers/export" className={secondaryButtonClass}>
          Download CSV
        </a>
      </div>

      <p className="mt-6 text-sm font-medium text-ink-900">
        {rows.length} {rows.length === 1 ? "subscriber" : "subscribers"}
      </p>

      {rows.length === 0 ? (
        <p className="mt-4 text-ink-600">No one has joined yet.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[30rem] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-ink-600">
                <th scope="col" className="py-2 pr-3 font-medium">Email</th>
                <th scope="col" className="py-2 pr-3 font-medium">Joined</th>
                <th scope="col" className="py-2 font-medium">Page</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-line">
                  <td className="py-2 pr-3 text-ink-900">{row.email}</td>
                  <td className="py-2 pr-3 text-ink-600">{dateFormat.format(row.createdAt)}</td>
                  <td className="py-2 text-ink-600">{row.source ?? "Unknown"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

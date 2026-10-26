import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Field, SubmitButton } from "@/components/admin/catalog/action-form";
import { NameSlugFields } from "@/components/admin/catalog/name-slug-fields";
import { cardClass, inputClass, linkClass } from "@/components/admin/catalog/styles";
import { createCollectionAction } from "@/lib/admin/catalog/collection-actions";
import { listCollections } from "@/lib/admin/catalog/collections";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Collections" };

export default async function AdminCollectionsPage(props: PageProps<"/admin/collections">) {
  await requireAdmin("/admin/collections");
  const rows = await listCollections(getDb());
  const deleted = (await props.searchParams).deleted;

  return (
    <div className="max-w-3xl">
      <h1 className="heading-serif text-3xl">Collections</h1>
      <p className="mt-2 text-ink-600">
        Collections group products on the store, like &quot;New arrivals&quot; or &quot;Hoodies&quot;.
      </p>
      {deleted ? (
        <p role="status" className="mt-4 rounded-md bg-green-100 px-4 py-3 text-sm text-green-900">
          The collection was deleted. Its products are still in the shop.
        </p>
      ) : null}

      {rows.length === 0 ? (
        <p className="mt-6 text-ink-600">No collections yet.</p>
      ) : (
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center justify-between py-3">
              <Link href={`/admin/collections/${row.id}`} className={linkClass}>
                {row.name}
              </Link>
              <span className="text-sm text-ink-600">
                {row.productCount} {row.productCount === 1 ? "product" : "products"}
              </span>
            </li>
          ))}
        </ul>
      )}

      <section aria-labelledby="new-collection" className={`${cardClass} mt-8`}>
        <h2 id="new-collection" className="mb-3 text-lg font-semibold text-ink-900">
          Add a collection
        </h2>
        <ActionForm action={createCollectionAction} className="space-y-4">
          <NameSlugFields nameLabel="Collection name" pathPrefix="/collections/" autoSlug />
          <Field label="Description (optional)" name="description">
            <textarea name="description" rows={3} maxLength={2000} className={inputClass} />
          </Field>
          <SubmitButton pendingLabel="Creating...">Create collection</SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}

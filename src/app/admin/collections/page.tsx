import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Field, SubmitButton } from "@/components/admin/catalog/action-form";
import { NameSlugFields } from "@/components/admin/catalog/name-slug-fields";
import { cardClass, inputClass, linkClass } from "@/components/admin/catalog/styles";
import { createCollectionAction } from "@/lib/admin/catalog/collection-actions";
import { groupCollections, listCollections, type CollectionListRow } from "@/lib/admin/catalog/collections";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Collections" };

function CollectionGroup({
  id,
  title,
  blurb,
  rows,
  empty,
}: {
  id: string;
  title: string;
  blurb: string;
  rows: CollectionListRow[];
  empty: string;
}) {
  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="text-lg font-semibold text-ink-900">
        {title}
      </h2>
      <p className="mt-1 text-sm text-ink-600">{blurb}</p>
      {rows.length === 0 ? (
        <p className="mt-3 text-ink-600">{empty}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line border-y border-line">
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
    </section>
  );
}

export default async function AdminCollectionsPage(props: PageProps<"/admin/collections">) {
  await requireAdmin("/admin/collections");
  const { prints, cuts, others } = groupCollections(await listCollections(getDb()));
  const deleted = (await props.searchParams).deleted;

  return (
    <div className="max-w-3xl">
      <h1 className="heading-serif text-3xl">Collections</h1>
      <p className="mt-2 text-ink-600">
        Collections group the products in your store. Each product has one print and one cut.
      </p>
      {deleted ? (
        <p role="status" className="mt-4 rounded-md bg-green-100 px-4 py-3 text-sm text-green-900">
          The collection was deleted. Its products are still in the shop.
        </p>
      ) : null}

      <CollectionGroup
        id="prints-heading"
        title="Prints"
        blurb="The fabric pattern, such as Alpine Deer."
        rows={prints}
        empty="No prints yet. Add one below."
      />
      <CollectionGroup
        id="cuts-heading"
        title="Cuts"
        blurb="Who it's made for, such as Men or Baby. These run the store's menu, so they are fixed and only their descriptions can be edited."
        rows={cuts}
        empty="No cuts yet."
      />
      {others.length > 0 ? (
        <CollectionGroup
          id="other-heading"
          title="Other groups"
          blurb="Any other way of grouping products, such as New arrivals."
          rows={others}
          empty=""
        />
      ) : null}

      <section aria-labelledby="new-collection" className={`${cardClass} mt-8`}>
        <h2 id="new-collection" className="mb-3 text-lg font-semibold text-ink-900">
          Add a print or group
        </h2>
        <ActionForm action={createCollectionAction} className="space-y-4">
          <fieldset>
            <legend className="text-sm font-medium text-ink-900">What is it?</legend>
            <div className="mt-2 space-y-1">
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="kind" value="print" defaultChecked />
                Print (a fabric pattern, like Alpine Deer)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="kind" value="other" />
                Other group (like New arrivals)
              </label>
            </div>
          </fieldset>
          <NameSlugFields nameLabel="Name" pathPrefix="/collections/" autoSlug />
          <Field label="Description (optional)" name="description">
            <textarea name="description" rows={3} maxLength={2000} className={inputClass} />
          </Field>
          <SubmitButton pendingLabel="Creating...">Add</SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}

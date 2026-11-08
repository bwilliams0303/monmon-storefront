import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, Field, SubmitButton } from "@/components/admin/catalog/action-form";
import { NameSlugFields } from "@/components/admin/catalog/name-slug-fields";
import { cardClass, inputClass, linkClass } from "@/components/admin/catalog/styles";
import {
  collectionProductAction,
  deleteCollectionAction,
  updateCollectionAction,
} from "@/lib/admin/catalog/collection-actions";
import { getCollectionForAdmin } from "@/lib/admin/catalog/collections";
import { idSchema } from "@/lib/admin/catalog/parse";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Edit collection" };

export default async function EditCollectionPage(props: PageProps<"/admin/collections/[id]">) {
  const { id: rawId } = await props.params;
  await requireAdmin(`/admin/collections/${encodeURIComponent(rawId)}`);

  const id = idSchema.safeParse(rawId);
  if (!id.success) notFound();
  const detail = await getCollectionForAdmin(getDb(), id.data);
  if (!detail) notFound();
  const { collection, products, others } = detail;
  const created = (await props.searchParams).created;
  const isCut = collection.kind === "cut";
  const kindLabel = { print: "Print", cut: "Cut", other: "Other group" }[collection.kind];

  return (
    <div className="max-w-3xl space-y-10">
      <header>
        <Link href="/admin/collections" className={`${linkClass} text-sm`}>
          Back to collections
        </Link>
        <h1 className="mt-3 heading-serif text-3xl">{collection.name}</h1>
        <p className="mt-1 text-sm text-ink-600">{kindLabel}</p>
        <p className="mt-1 text-sm">
          <Link href={`/collections/${collection.slug}`} className={linkClass}>
            View in the store
          </Link>
        </p>
        {created ? (
          <p role="status" className="mt-4 rounded-md bg-green-100 px-4 py-3 text-sm text-green-900">
            Collection created. Add products to it below.
          </p>
        ) : null}
      </header>

      <section aria-labelledby="details-heading">
        <h2 id="details-heading" className="mb-3 text-lg font-semibold text-ink-900">
          Details
        </h2>
        <ActionForm action={updateCollectionAction} className={`${cardClass} space-y-4`}>
          <input type="hidden" name="collectionId" value={collection.id} />
          {isCut ? (
            <>
              <input type="hidden" name="name" value={collection.name} />
              <input type="hidden" name="slug" value={collection.slug} />
              <p className="text-sm text-ink-600">
                {collection.name} is one of the store&apos;s fixed cuts. It runs the store&apos;s menu, so its
                name and web address (/collections/{collection.slug}) can&apos;t change. You can
                edit the description.
              </p>
            </>
          ) : (
            <>
              <fieldset>
                <legend className="text-sm font-medium text-ink-900">What is it?</legend>
                <div className="mt-2 space-y-1">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="radio" name="kind" value="print" defaultChecked={collection.kind === "print"} />
                    Print (a fabric pattern, like Alpine Deer)
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="radio" name="kind" value="other" defaultChecked={collection.kind === "other"} />
                    Other group (like New arrivals)
                  </label>
                </div>
              </fieldset>
              <NameSlugFields
                nameLabel="Name"
                initialName={collection.name}
                initialSlug={collection.slug}
                pathPrefix="/collections/"
                autoSlug={false}
              />
            </>
          )}
          <Field label="Description (optional)" name="description">
            <textarea
              name="description"
              rows={3}
              maxLength={2000}
              defaultValue={collection.description}
              className={inputClass}
            />
          </Field>
          <SubmitButton>Save details</SubmitButton>
        </ActionForm>
      </section>

      <section aria-labelledby="products-heading">
        <h2 id="products-heading" className="mb-1 text-lg font-semibold text-ink-900">
          Products in this collection
        </h2>
        <p className="mb-3 text-sm text-ink-600">
          They show in this order on the store. Draft and archived products are hidden there.
        </p>
        {products.length === 0 ? (
          <p className="text-ink-600">No products yet.</p>
        ) : (
          <ol className="divide-y divide-line border-y border-line">
            {products.map((product, index) => (
              <li key={product.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="w-6 text-sm tabular-nums text-ink-600">{index + 1}.</span>
                <Link href={`/admin/products/${product.id}`} className={`${linkClass} flex-1`}>
                  {product.name}
                </Link>
                {product.status !== "active" ? (
                  <span className="text-xs text-ink-600">({product.status})</span>
                ) : null}
                {(
                  [
                    ["up", "Move earlier"],
                    ["down", "Move later"],
                    ["remove", "Remove"],
                  ] as const
                ).map(([intent, label]) => (
                  <ActionForm key={intent} action={collectionProductAction} quiet>
                    <input type="hidden" name="collectionId" value={collection.id} />
                    <input type="hidden" name="productId" value={product.id} />
                    <input type="hidden" name="intent" value={intent} />
                    <SubmitButton
                      variant="secondary"
                      pendingLabel="..."
                      ariaLabel={`${label}: ${product.name}`}
                      confirm={intent === "remove" ? `Remove "${product.name}" from this collection? The product stays in the shop.` : undefined}
                    >
                      {label}
                    </SubmitButton>
                  </ActionForm>
                ))}
              </li>
            ))}
          </ol>
        )}

        {others.length > 0 ? (
          <ActionForm action={collectionProductAction} resetOnSuccess className="mt-4 flex flex-wrap items-end gap-3">
            <input type="hidden" name="collectionId" value={collection.id} />
            <input type="hidden" name="intent" value="add" />
            <Field label="Add a product" name="productId" className="min-w-64">
              <select name="productId" required defaultValue="" className={inputClass}>
                <option value="" disabled>
                  Choose a product...
                </option>
                {others.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <SubmitButton pendingLabel="Adding...">Add</SubmitButton>
          </ActionForm>
        ) : null}
      </section>

      {isCut ? null : (
      <section aria-labelledby="remove-heading" className={cardClass}>
        <h2 id="remove-heading" className="mb-2 text-lg font-semibold text-ink-900">
          Delete this collection
        </h2>
        <ActionForm action={deleteCollectionAction}>
          <p className="mb-3 text-sm text-ink-600">
            Only the collection goes away. Its products stay in the shop.
          </p>
          <input type="hidden" name="collectionId" value={collection.id} />
          <SubmitButton
            variant="danger"
            pendingLabel="Deleting..."
            confirm={`Delete the collection "${collection.name}"? Its products stay in the shop.`}
          >
            Delete collection
          </SubmitButton>
        </ActionForm>
      </section>
      )}
    </div>
  );
}

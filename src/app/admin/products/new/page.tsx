import type { Metadata } from "next";
import { asc } from "drizzle-orm";
import Link from "next/link";
import { ActionForm, Field, SubmitButton } from "@/components/admin/catalog/action-form";
import { NameSlugFields } from "@/components/admin/catalog/name-slug-fields";
import { PrintCutFields } from "@/components/admin/catalog/print-cut-fields";
import { cardClass, inputClass, linkClass } from "@/components/admin/catalog/styles";
import { createProductAction } from "@/lib/admin/catalog/product-actions";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb, collections, DEFAULT_STRIPE_TAX_CODE } from "@/lib/db";

export const metadata: Metadata = { title: "New product" };

export default async function NewProductPage() {
  await requireAdmin("/admin/products/new");
  const allCollections = await getDb()
    .select({ id: collections.id, name: collections.name, kind: collections.kind })
    .from(collections)
    .orderBy(asc(collections.name));
  const otherGroups = allCollections.filter((c) => c.kind === "other");

  return (
    <div className="max-w-2xl">
      <Link href="/admin/products" className={`${linkClass} text-sm`}>
        Back to products
      </Link>
      <h1 className="mt-3 heading-serif text-3xl">Add a product</h1>
      <p className="mt-2 text-ink-600">
        It starts as a draft that only you can see. After saving you can add sizes, colors, prices
        and photos, then make it live.
      </p>

      <ActionForm action={createProductAction} className={`${cardClass} mt-6 space-y-4`}>
        <NameSlugFields nameLabel="Product name" pathPrefix="/products/" autoSlug />
        <Field label="Description" name="description">
          <textarea name="description" rows={5} maxLength={5000} className={inputClass} />
        </Field>
        <Field
          label="Tax category (Stripe tax code)"
          name="stripeTaxCode"
          hint="Leave this as it is for clothing."
        >
          <input
            name="stripeTaxCode"
            defaultValue={DEFAULT_STRIPE_TAX_CODE}
            maxLength={20}
            className={inputClass}
          />
        </Field>
        <PrintCutFields collections={allCollections.map((c) => ({ ...c, selected: false }))} />
        {otherGroups.length > 0 ? (
          <fieldset>
            <legend className="text-sm font-medium text-ink-900">Other groups</legend>
            <div className="mt-2 space-y-1">
              {otherGroups.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="collectionId" value={c.id} />
                  {c.name}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        <SubmitButton pendingLabel="Creating...">Create draft</SubmitButton>
      </ActionForm>
    </div>
  );
}

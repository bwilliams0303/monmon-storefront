import { updateProductAction } from "@/lib/admin/catalog/product-actions";
import type { AdminProductDetail } from "@/lib/admin/catalog/products";
import { ActionForm, Field, SubmitButton } from "./action-form";
import { NameSlugFields } from "./name-slug-fields";
import { PrintCutFields } from "./print-cut-fields";
import { cardClass, inputClass } from "./styles";

/** Name, address, description, status, tax code, print, cut and other groups of an existing product. */
export function ProductForm({ detail }: { detail: AdminProductDetail }) {
  const { product } = detail;
  const otherGroups = detail.collections.filter((c) => c.kind === "other");
  return (
    <ActionForm action={updateProductAction} className={`${cardClass} space-y-4`}>
      <input type="hidden" name="productId" value={product.id} />
      <NameSlugFields
        nameLabel="Product name"
        initialName={product.name}
        initialSlug={product.slug}
        pathPrefix="/products/"
        autoSlug={false}
      />
      <Field label="Description" name="description">
        <textarea
          name="description"
          rows={5}
          maxLength={5000}
          defaultValue={product.description}
          className={inputClass}
        />
      </Field>
      <Field
        label="Status"
        name="status"
        hint="Draft and Archived products are hidden from the store. Archive a product you no longer sell instead of deleting it."
      >
        <select name="status" defaultValue={product.status} className={inputClass}>
          <option value="draft">Draft (not in the store yet)</option>
          <option value="active">Live (shown in the store)</option>
          <option value="archived">Archived (hidden, kept for order history)</option>
        </select>
      </Field>
      <Field
        label="Tax category (Stripe tax code)"
        name="stripeTaxCode"
        hint="Leave this as it is for clothing."
      >
        <input
          name="stripeTaxCode"
          defaultValue={product.stripeTaxCode}
          maxLength={20}
          className={inputClass}
        />
      </Field>
      <PrintCutFields collections={detail.collections} />
      {otherGroups.length > 0 ? (
        <fieldset>
          <legend className="text-sm font-medium text-ink-900">Other groups</legend>
          <div className="mt-2 space-y-1">
            {otherGroups.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="collectionId" value={c.id} defaultChecked={c.selected} />
                {c.name}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <SubmitButton>Save details</SubmitButton>
    </ActionForm>
  );
}

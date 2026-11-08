import {
  addVariantAction,
  setVariantActiveAction,
  updateVariantAction,
} from "@/lib/admin/catalog/variant-actions";
import { centsToInput } from "@/lib/admin/catalog/parse";
import type { AdminVariant } from "@/lib/admin/catalog/products";
import { ActionForm, Field, SubmitButton } from "./action-form";
import { cardClass, inputClass } from "./styles";

function VariantFields({ variant, nextPosition }: { variant?: AdminVariant; nextPosition?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
      <Field label="Color" name="color">
        <input name="color" required maxLength={40} defaultValue={variant?.color} className={inputClass} />
      </Field>
      <Field label="Size" name="size">
        <input name="size" required maxLength={40} defaultValue={variant?.size} className={inputClass} />
      </Field>
      <Field label="SKU" name="sku" hint="Your own code. Must be different for every item.">
        <input name="sku" required maxLength={60} defaultValue={variant?.sku} className={inputClass} />
      </Field>
      <Field label="Price ($)" name="price">
        <input
          name="price"
          required
          inputMode="decimal"
          placeholder="28.00"
          defaultValue={variant ? centsToInput(variant.priceCents) : undefined}
          className={inputClass}
        />
      </Field>
      <Field
        label="Original price (optional)"
        name="compareAt"
        hint="Fill this in to show a sale. The original price appears crossed out."
      >
        <input
          name="compareAt"
          inputMode="decimal"
          placeholder="40.00"
          defaultValue={variant?.compareAtCents ? centsToInput(variant.compareAtCents) : undefined}
          className={inputClass}
        />
      </Field>
      <Field label="On hand" name="stock" hint="Units on the shelf.">
        <input
          name="stock"
          required
          inputMode="numeric"
          defaultValue={variant ? variant.onHand : 0}
          className={inputClass}
        />
      </Field>
      <Field label="Order" name="position" hint="Lower numbers show first.">
        <input
          name="position"
          inputMode="numeric"
          defaultValue={variant ? variant.position : nextPosition}
          className={inputClass}
        />
      </Field>
    </div>
  );
}

export function VariantsSection({
  productId,
  variants,
}: {
  productId: number;
  variants: AdminVariant[];
}) {
  const nextPosition = variants.reduce((max, v) => Math.max(max, v.position + 1), 0);

  return (
    <div className="space-y-4">
      {variants.length === 0 ? (
        <p className="text-ink-600">
          No sizes or colors yet. Add one below. A product needs at least one before it can go live.
        </p>
      ) : null}

      {variants.map((variant) => (
        <div
          key={variant.id}
          className={`${cardClass} ${variant.active ? "" : "bg-cream-300 opacity-80"}`}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium text-ink-900">
              {variant.color} / {variant.size}
              {variant.active ? null : (
                <span className="ml-2 rounded-full bg-cream-300 px-2 py-0.5 text-xs">Hidden</span>
              )}
            </h3>
            <p className="text-sm text-ink-600">
              On hand <strong>{variant.onHand}</strong> · On hold in checkouts{" "}
              <strong>{variant.onHold}</strong> · Available <strong>{variant.available}</strong>
            </p>
          </div>
          <ActionForm action={updateVariantAction} className="space-y-3">
            <input type="hidden" name="variantId" value={variant.id} />
            <input type="hidden" name="stockWas" value={variant.onHand} />
            <VariantFields variant={variant} />
            <SubmitButton>Save</SubmitButton>
          </ActionForm>
          <ActionForm action={setVariantActiveAction} className="mt-3">
            <input type="hidden" name="variantId" value={variant.id} />
            <input type="hidden" name="active" value={variant.active ? "false" : "true"} />
            <SubmitButton
              variant="secondary"
              pendingLabel="Working..."
              confirm={
                variant.active
                  ? `Hide ${variant.color} / ${variant.size} from the store? You can bring it back later.`
                  : undefined
              }
            >
              {variant.active ? "Hide from the store" : "Put back on sale"}
            </SubmitButton>
          </ActionForm>
        </div>
      ))}

      <div className={`${cardClass} border-dashed`}>
        <h3 className="mb-3 font-medium text-ink-900">Add a size and color</h3>
        <ActionForm action={addVariantAction} resetOnSuccess className="space-y-3">
          <input type="hidden" name="productId" value={productId} />
          <VariantFields nextPosition={nextPosition} />
          <SubmitButton pendingLabel="Adding...">Add</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}

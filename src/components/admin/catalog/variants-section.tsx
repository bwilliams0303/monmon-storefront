import {
  addVariantAction,
  setVariantActiveAction,
  updateVariantAction,
} from "@/lib/admin/catalog/variant-actions";
import { centsToInput } from "@/lib/admin/catalog/parse";
import type { AdminVariant } from "@/lib/admin/catalog/products";
import { formatWeight } from "@/lib/shipping/recommend";
import { ActionForm, Field, SubmitButton } from "./action-form";
import { cardClass, inputClass } from "./styles";

function VariantFields({ variant, nextPosition }: { variant?: AdminVariant; nextPosition?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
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
      <Field label="Weight (oz)" name="weight" hint="Weigh one folded set in ounces (16 oz = 1 lb).">
        <input
          name="weight"
          required
          inputMode="decimal"
          placeholder="14"
          defaultValue={variant?.weightOz ?? undefined}
          className={inputClass}
        />
      </Field>
      <Field label="Folded length (in)" name="length" hint="Measure one folded set, in inches.">
        <input
          name="length"
          required
          inputMode="decimal"
          placeholder="11"
          defaultValue={variant?.lengthIn ?? undefined}
          className={inputClass}
        />
      </Field>
      <Field label="Folded width (in)" name="width">
        <input
          name="width"
          required
          inputMode="decimal"
          placeholder="9"
          defaultValue={variant?.widthIn ?? undefined}
          className={inputClass}
        />
      </Field>
      <Field label="Folded height (in)" name="height">
        <input
          name="height"
          required
          inputMode="decimal"
          placeholder="2"
          defaultValue={variant?.heightIn ?? undefined}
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
              {variant.weightOz === null || variant.lengthIn === null || variant.widthIn === null || variant.heightIn === null ? (
                <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">
                  Weight or size missing
                </span>
              ) : null}
            </h3>
            <p className="text-sm text-ink-600">
              {variant.weightOz === null ? null : (
                <>
                  Weight <strong>{formatWeight(variant.weightOz)}</strong>
                  {variant.lengthIn !== null && variant.widthIn !== null && variant.heightIn !== null ? (
                    <>
                      , folded <strong>{variant.lengthIn} x {variant.widthIn} x {variant.heightIn} in</strong>
                    </>
                  ) : null}{" "}
                  ·{" "}
                </>
              )}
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

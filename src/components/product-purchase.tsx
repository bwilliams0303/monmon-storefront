"use client";

import { useState, type ReactNode } from "react";
import { lowestPoint, pricesDiffer } from "@/lib/catalog/price";
import {
  findVariant,
  imagesForColor,
  isColorSoldOut,
  isCombinationAvailable,
  listColors,
  listSizes,
  selectionQuery,
} from "@/lib/catalog/selection";
import type { CatalogImage, CatalogVariant } from "@/lib/catalog/types";
import type { SizeChartKey } from "@/lib/catalog/size-charts";
import { STORE_CONFIG } from "@/lib/store-config";
import { CartAddButton } from "./cart-add-button";
import { Price } from "./price";
import { ProductGallery } from "./product/gallery";
import { SizeGuideDialog } from "./size-guide-dialog";

type Props = {
  name: string;
  variants: CatalogVariant[];
  images: CatalogImage[];
  /** Already validated on the server (see resolveSelection). */
  initialColor: string | undefined;
  initialSize: string | undefined;
  /** Rendered right under the price (the rating summary). */
  afterPrice?: ReactNode;
  /** Small label over the name (the print, e.g. "Blossom"). */
  eyebrow?: string;
  /** Which size chart the "Size guide" pop-up shows; null hides the link. */
  sizeChart?: SizeChartKey | null;
  /** Rendered under the Add to cart button (assurances, accordions). */
  children?: ReactNode;
};

const LOW_STOCK_THRESHOLD = 5;

const optionLabel =
  "flex min-h-11 min-w-12 cursor-pointer items-center justify-center whitespace-nowrap rounded-full border border-line-strong px-[18px] text-[13px] leading-5 tracking-[0.04em] text-moss transition-colors hover:border-olive " +
  "peer-checked:border-olive peer-checked:bg-olive peer-checked:text-warm-white " +
  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-olive " +
  "peer-disabled:cursor-not-allowed peer-disabled:border-line peer-disabled:text-stone peer-disabled:line-through peer-disabled:hover:border-line";

/** The "(sold out)" note on colour and size pills: small, in the pill's own text colour, never faded. */
const SOLD_OUT_NOTE = "ml-1 text-label";

/** Size pills strike through the size itself (not the whole label) when it is sold out. */
const sizeOptionLabel = optionLabel.replace(" peer-disabled:line-through", "");

export function ProductPurchase({
  name,
  variants,
  images,
  initialColor,
  initialSize,
  afterPrice,
  eyebrow,
  sizeChart = null,
  children,
}: Props) {
  const [color, setColor] = useState(initialColor);
  const [size, setSize] = useState(initialSize);
  const [quantity, setQuantity] = useState(1);

  const colors = listColors(variants);
  const sizes = listSizes(variants);
  const variant = findVariant(variants, color, size);
  const galleryImages = imagesForColor(images, variants, color);

  const available = variant?.available ?? 0;
  const maxQuantity = Math.max(1, Math.min(available, STORE_CONFIG.maxQuantityPerLine));
  const safeQuantity = Math.min(quantity, maxQuantity);

  function syncUrl(next: { color?: string; size?: string }) {
    // Replace (not push) so option clicks don't fill the back button; no server round trip.
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${selectionQuery(next)}`,
    );
  }

  function chooseColor(next: string) {
    setColor(next);
    setQuantity(1);
    syncUrl({ color: next, size });
  }

  function chooseSize(next: string) {
    setSize(next);
    setQuantity(1);
    syncUrl({ color, size: next });
  }

  // Empty until a size is chosen: the button already says "Select a size".
  let availabilityText: string;
  if (!variant) {
    availabilityText = size ? "Not available in this color" : "";
  } else if (available <= 0) {
    availabilityText = "Sold out";
  } else if (available <= LOW_STOCK_THRESHOLD) {
    availabilityText = `Only ${available} left`;
  } else {
    availabilityText = "In stock";
  }

  const cheapest = lowestPoint(variants);

  const buttonLabel = !variant
    ? "Select a size"
    : available <= 0
      ? "Sold out"
      : "Add to cart";

  return (
    <div className="grid gap-10 lg:grid-cols-[58fr_42fr] lg:gap-16">
      <ProductGallery
        // Start from the first photo again when the color (and so the photo set) changes.
        key={color ?? "all"}
        images={galleryImages}
        productName={name}
        variants={variants}
      />

      {/* Not sticky: with the family set under the button the column is taller than the screen, and a pinned column would hide its accordions behind an inner scroll. */}
      <div>
        {eyebrow ? <p className="text-small text-stone">{eyebrow}</p> : null}
        <h1 className="heading-serif mt-2 text-[44px] leading-[1.02] sm:text-[60px]">{name}</h1>
        <p className="mt-3 text-lead text-stone">
          {variant ? (
            <Price point={variant} />
          ) : cheapest ? (
            <Price point={cheapest} from={pricesDiffer(variants.map((v) => v.priceCents))} />
          ) : null}
        </p>
        {afterPrice}

        <fieldset className="mt-8">
          <legend className="label-caps">Color{color ? `: ${color}` : ""}</legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {colors.map((c, i) => (
              <div key={c}>
                <input
                  type="radio"
                  name="color"
                  id={`color-${i}`}
                  value={c}
                  checked={c === color}
                  onChange={() => chooseColor(c)}
                  className="peer sr-only"
                />
                <label htmlFor={`color-${i}`} className={optionLabel}>
                  {c}
                  {isColorSoldOut(variants, c) ? (
                    <span className={SOLD_OUT_NOTE}>(sold out)</span>
                  ) : null}
                </label>
              </div>
            ))}
          </div>
        </fieldset>

        <fieldset className="relative mt-6">
          <legend className="label-caps">Size{size ? `: ${size}` : ""}</legend>
          {sizeChart ? <SizeGuideDialog chartKey={sizeChart} /> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            {sizes.map((s, i) => {
              const ok = isCombinationAvailable(variants, color, s);
              return (
                <div key={s}>
                  <input
                    type="radio"
                    name="size"
                    id={`size-${i}`}
                    value={s}
                    checked={s === size}
                    disabled={!ok}
                    onChange={() => chooseSize(s)}
                    className="peer sr-only"
                  />
                  <label htmlFor={`size-${i}`} className={sizeOptionLabel}>
                    {/* Only the size is struck through, so the "(sold out)" note stays readable. */}
                    <span className={ok ? undefined : "line-through"}>{s}</span>
                    {ok ? null : <span className={SOLD_OUT_NOTE}>(sold out)</span>}
                  </label>
                </div>
              );
            })}
          </div>
        </fieldset>

        <div className="mt-6">
          <label htmlFor="quantity" className="label-caps block">
            Quantity
          </label>
          <select
            id="quantity"
            value={safeQuantity}
            onChange={(e) => setQuantity(Number(e.target.value))}
            disabled={available <= 0}
            className="input mt-3 w-28"
          >
            {Array.from({ length: maxQuantity }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>

        <p
          aria-live="polite"
          className={`mt-6 min-h-[22px] text-small ${
            variant && available <= 0
              ? "font-medium text-moss"
              : variant && available <= LOW_STOCK_THRESHOLD
                ? "font-medium text-olive"
                : "text-stone"
          }`}
        >
          {availabilityText}
        </p>

        <div className="mt-3">
          <CartAddButton
            // Remount on selection changes so old feedback is cleared.
            key={`${variant?.id ?? "none"}-${safeQuantity}`}
            variantId={variant?.id ?? null}
            quantity={safeQuantity}
            disabled={!variant || available <= 0}
            label={buttonLabel}
          />
        </div>

        {children}
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { formatPrice, priceLabel } from "@/lib/catalog/format";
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
import { addToCart } from "./add-to-cart";
import { ProductImage } from "./product-image";

type Props = {
  name: string;
  variants: CatalogVariant[];
  images: CatalogImage[];
  /** Already validated on the server (see resolveSelection). */
  initialColor: string | undefined;
  initialSize: string | undefined;
};

const MAX_QUANTITY = 10;
const LOW_STOCK_THRESHOLD = 5;

const optionLabel =
  "flex min-w-12 cursor-pointer items-center justify-center rounded-md border border-neutral-300 px-3 py-2 text-sm text-neutral-900 " +
  "peer-checked:border-neutral-900 peer-checked:bg-neutral-900 peer-checked:text-white " +
  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-neutral-900 " +
  "peer-disabled:cursor-not-allowed peer-disabled:border-neutral-200 peer-disabled:bg-neutral-50 peer-disabled:text-neutral-500 peer-disabled:line-through";

export function ProductPurchase({
  name,
  variants,
  images,
  initialColor,
  initialSize,
}: Props) {
  const [color, setColor] = useState(initialColor);
  const [size, setSize] = useState(initialSize);
  const [imageIndex, setImageIndex] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [message, setMessage] = useState("");

  const colors = listColors(variants);
  const sizes = listSizes(variants);
  const variant = findVariant(variants, color, size);
  const galleryImages = imagesForColor(images, variants, color);
  const mainImage = galleryImages[imageIndex] ?? galleryImages[0];

  const available = variant?.available ?? 0;
  const maxQuantity = Math.max(1, Math.min(available, MAX_QUANTITY));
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
    setImageIndex(0);
    setQuantity(1);
    setMessage("");
    syncUrl({ color: next, size });
  }

  function chooseSize(next: string) {
    setSize(next);
    setQuantity(1);
    setMessage("");
    syncUrl({ color, size: next });
  }

  function handleAddToCart() {
    if (!variant || available <= 0) return;
    addToCart({ variantId: variant.id, quantity: safeQuantity });
    // TODO (Phase 4): remove once the cart exists and gives real feedback.
    setMessage("The cart is not available yet.");
  }

  let availabilityText: string;
  if (!variant) {
    availabilityText = size ? "Not available in this color" : "Select a size";
  } else if (available <= 0) {
    availabilityText = "Sold out";
  } else if (available <= LOW_STOCK_THRESHOLD) {
    availabilityText = `Only ${available} left`;
  } else {
    availabilityText = "In stock";
  }

  const buttonLabel = !variant
    ? "Select a size"
    : available <= 0
      ? "Sold out"
      : "Add to cart";

  return (
    <div className="grid gap-8 lg:grid-cols-2 lg:gap-12">
      <div>
        {mainImage ? (
          <div className="overflow-hidden rounded-md bg-neutral-100">
            <ProductImage
              // Re-mount on change so the browser picks the right srcset candidate.
              key={mainImage.id}
              image={mainImage}
              sizes="(min-width: 1024px) 50vw, 100vw"
              priority={imageIndex === 0}
              className="h-auto w-full"
            />
          </div>
        ) : null}
        {galleryImages.length > 1 ? (
          <ul aria-label="Product images" className="mt-3 grid grid-cols-5 gap-2">
            {galleryImages.map((image, index) => (
              <li key={image.id}>
                <button
                  type="button"
                  onClick={() => setImageIndex(index)}
                  aria-label={`Show image ${index + 1} of ${galleryImages.length}`}
                  aria-current={index === imageIndex}
                  className={`block w-full overflow-hidden rounded-md border-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 ${
                    index === imageIndex ? "border-neutral-900" : "border-transparent"
                  }`}
                >
                  <ProductImage
                    image={image}
                    sizes="(min-width: 1024px) 10vw, 20vw"
                    className="h-auto w-full"
                  />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 sm:text-3xl">
          {name}
        </h1>
        <p className="mt-2 text-xl text-neutral-900">
          {variant
            ? formatPrice(variant.priceCents)
            : priceLabel(variants.map((v) => v.priceCents))}
        </p>

        <fieldset className="mt-6">
          <legend className="text-sm font-medium text-neutral-900">
            Color{color ? `: ${color}` : ""}
          </legend>
          <div className="mt-2 flex flex-wrap gap-2">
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
                    <span className="ml-1 text-xs opacity-80">(sold out)</span>
                  ) : null}
                </label>
              </div>
            ))}
          </div>
        </fieldset>

        <fieldset className="mt-6">
          <legend className="text-sm font-medium text-neutral-900">
            Size{size ? `: ${size}` : ""}
          </legend>
          <div className="mt-2 flex flex-wrap gap-2">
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
                  <label htmlFor={`size-${i}`} className={optionLabel}>
                    {s}
                    {ok ? null : <span className="sr-only"> (sold out)</span>}
                  </label>
                </div>
              );
            })}
          </div>
        </fieldset>

        <p
          className={`mt-4 text-sm ${
            variant && available <= 0 ? "font-medium text-red-700" : "text-neutral-700"
          }`}
        >
          {availabilityText}
        </p>

        <div className="mt-6 flex items-end gap-4">
          <div>
            <label htmlFor="quantity" className="block text-sm font-medium text-neutral-900">
              Quantity
            </label>
            <select
              id="quantity"
              value={safeQuantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              disabled={available <= 0}
              className="mt-2 rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:bg-neutral-50 disabled:text-neutral-500"
            >
              {Array.from({ length: maxQuantity }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={handleAddToCart}
            disabled={!variant || available <= 0}
            className="flex-1 rounded-md bg-neutral-900 px-6 py-3 text-sm font-medium text-white hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:cursor-not-allowed disabled:bg-neutral-300 disabled:text-neutral-700"
          >
            {buttonLabel}
          </button>
        </div>
        <p role="status" className="mt-2 min-h-5 text-sm text-neutral-700">
          {message}
        </p>
      </div>
    </div>
  );
}

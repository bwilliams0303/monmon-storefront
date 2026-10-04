"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { addToCartAction } from "@/lib/cart/actions";

type Props = {
  /** Null when no variant is selected yet. */
  variantId: number | null;
  quantity: number;
  disabled: boolean;
  label: string;
};

/**
 * Add to cart button with pending, success and error feedback. Only the
 * variant id and quantity are sent; the server validates both and checks stock.
 * Give it a `key` that changes with the selection so old feedback is cleared.
 */
export function CartAddButton({ variantId, quantity, disabled, label }: Props) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  function handleClick() {
    if (variantId === null) return;
    setResult(null);
    startTransition(async () => {
      try {
        setResult(await addToCartAction({ variantId, quantity }));
      } catch {
        setResult({ ok: false, message: "Something went wrong. Please try again." });
      }
    });
  }

  return (
    <div className="relative flex-1">
      <button
        type="button"
        onClick={handleClick}
        disabled={disabled || pending}
        aria-busy={pending}
        className="w-full rounded-md bg-neutral-900 px-6 py-3 text-sm font-medium text-white hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:cursor-not-allowed disabled:bg-neutral-300 disabled:text-neutral-700"
      >
        {pending ? "Adding..." : label}
      </button>
      <p
        role="status"
        className={`absolute left-0 top-full mt-2 w-full text-sm ${
          result && !result.ok ? "font-medium text-red-700" : "text-neutral-700"
        }`}
      >
        {result?.message}{" "}
        {result?.ok ? (
          <Link href="/cart" className="font-medium underline">
            View cart
          </Link>
        ) : null}
      </p>
    </div>
  );
}

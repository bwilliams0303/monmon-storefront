"use client";

import { useEffect, useRef, useState } from "react";

export const CART_HEADING_ID = "cart-heading";

/**
 * Tells screen readers when the cart changed. Update and Remove re-render the page silently, and
 * after a change the button that had focus is replaced, so focus would fall to the page body.
 * When the cart's contents differ from the last render this says what it holds now (in a polite
 * status region) and, if focus was lost, moves it to the page heading.
 * Render it in every branch of the page, at the same place, so it is not remounted.
 */
export function CartStatus({ itemCount, linesKey }: { itemCount: number; linesKey: string }) {
  const previous = useRef(linesKey);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (previous.current === linesKey) return;
    previous.current = linesKey;
    setMessage(itemCount === 0 ? "Your cart is empty." : `Cart updated. ${itemCount} ${itemCount === 1 ? "item" : "items"}.`);
    if (document.activeElement === document.body) document.getElementById(CART_HEADING_ID)?.focus();
  }, [linesKey, itemCount]);

  return (
    <p role="status" data-cart-status className="sr-only">
      {message}
    </p>
  );
}

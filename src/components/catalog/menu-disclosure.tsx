"use client";

import Link from "next/link";
import { useCallback, useId, useRef, useState } from "react";
import { useDismissable } from "@/components/use-dismissable";

/**
 * A "Size" or "Sort" control: a button that opens a list of links. Choosing an option loads the
 * page with that option in the URL. The button says whether the list is open (aria-expanded);
 * Escape, a click elsewhere or tabbing out of the list closes it, and Escape puts focus back on
 * the button.
 */
export function MenuDisclosure({
  label,
  options,
}: {
  /** Shown on the button, e.g. "Sort: Featured". */
  label: string;
  options: { label: string; href: string; current: boolean }[];
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const close = useCallback(() => setOpen(false), []);
  const dismissable = useDismissable({ open, onClose: close, wrapper: box, toggle: button });

  return (
    <div ref={box} className="relative" {...dismissable}>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 min-w-11 cursor-pointer items-center gap-1.5 text-[13px] text-moss hover:text-olive"
      >
        {label}
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
          className={open ? "rotate-180" : undefined}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      <ul
        id={listId}
        hidden={!open}
        className="absolute right-0 top-full z-10 mt-1 max-h-72 min-w-48 overflow-y-auto border border-sage bg-warm-white py-2"
      >
        {options.map((option) => (
          <li key={option.label}>
            <Link
              href={option.href}
              aria-current={option.current ? "true" : undefined}
              onClick={() => setOpen(false)}
              className="flex min-h-11 items-center justify-between gap-3 px-4 text-[13px] text-moss hover:bg-linen aria-[current=true]:font-medium aria-[current=true]:text-olive"
            >
              {option.label}
              {/* The selected option is marked by more than colour. */}
              {option.current ? <span aria-hidden="true">&#10003;</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

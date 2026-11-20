"use client";

import { useId, useState, type ReactNode } from "react";

/**
 * A quiet, hairline-separated disclosure: a real button (aria-expanded, aria-controls) that
 * shows or hides its panel. Stack several inside a `border-t border-olive` wrapper.
 */
export function Accordion({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();

  return (
    <div className="border-b border-line">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-4 py-3 text-left"
      >
        <span className="font-display text-[26px] font-medium leading-tight text-olive">{title}</span>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          aria-hidden="true"
          focusable="false"
          className="shrink-0 text-sage"
        >
          <path d="M4 12h16" />
          {open ? null : <path d="M12 4v16" />}
        </svg>
      </button>
      <div id={panelId} hidden={!open} className="pb-6 text-body text-moss">
        {children}
      </div>
    </div>
  );
}

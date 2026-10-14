"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-700";

export const primaryButton = `rounded-md bg-sage-700 px-5 py-2.5 text-sm font-semibold text-cream-100 hover:bg-ink-900 disabled:cursor-not-allowed disabled:bg-sage-700/40 ${focusRing}`;
export const secondaryButton = `rounded-md border border-line bg-cream-100 px-4 py-2.5 text-sm font-medium text-ink-900 hover:bg-cream-300 disabled:cursor-not-allowed disabled:text-ink-600 ${focusRing}`;

/**
 * A modal dialog built on the native <dialog> element (focus is trapped and Escape
 * closes it). Render it only while it should be open. `locked` blocks Escape while
 * work is running.
 */
export function Modal({
  title,
  onClose,
  locked = false,
  children,
}: {
  title: string;
  onClose: () => void;
  locked?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(event) => {
        if (locked) event.preventDefault();
      }}
      className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-lg border border-line bg-cream-100 p-0 text-ink-900 shadow-xl backdrop:bg-black/50"
    >
      <div className="p-6">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}

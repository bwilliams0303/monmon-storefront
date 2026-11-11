"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

// The dialog button classes live with the other admin classes; dialogs.tsx and orders-table.tsx import them from here.
export {
  focusRing,
  modalPrimaryButtonClass as primaryButton,
  modalSecondaryButtonClass as secondaryButton,
} from "@/components/admin/catalog/styles";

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
      className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-lg border border-line bg-cream p-0 text-moss shadow-xl backdrop:bg-black/50"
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

"use client";

import { useEffect, type FocusEvent, type KeyboardEvent, type RefObject } from "react";

/**
 * The closing rules shared by the header's Help dropdown and the Size / Sort menus: a click
 * outside the wrapper closes it, Escape closes it and puts focus back on the toggle button, and
 * moving focus out of the wrapper closes it. Spread the returned props on the wrapper element
 * (the one that contains both the button and the panel).
 */
export function useDismissable({
  open,
  onClose,
  wrapper,
  toggle,
}: {
  open: boolean;
  onClose: () => void;
  wrapper: RefObject<HTMLElement | null>;
  toggle: RefObject<HTMLElement | null>;
}) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, onClose, wrapper]);

  return {
    onKeyDown(event: KeyboardEvent) {
      if (open && event.key === "Escape") {
        event.preventDefault();
        onClose();
        toggle.current?.focus();
      }
    },
    onBlur(event: FocusEvent<HTMLElement>) {
      if (open && !event.currentTarget.contains(event.relatedTarget as Node | null)) onClose();
    },
  };
}

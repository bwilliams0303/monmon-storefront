"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/**
 * The submit button of a cart line's Update or Remove form. While the form's server action runs
 * it shows `pendingLabel` and is disabled, so a second click can't send the action twice.
 * `children` carries the visually hidden part of the name (the item) that screen readers still need.
 */
export function CartLineSubmit({
  label,
  pendingLabel,
  className,
  children,
}: {
  label: string;
  pendingLabel: string;
  className: string;
  children?: ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className={className}>
      {pending ? pendingLabel : label}
      {children}
    </button>
  );
}

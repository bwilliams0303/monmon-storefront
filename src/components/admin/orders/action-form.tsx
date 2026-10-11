"use client";

import { useActionState, type ReactNode } from "react";
import type { AdminActionState } from "@/lib/admin/orders/actions";

const initial: AdminActionState = { error: null, message: null };

const buttonStyles = {
  primary:
    "rounded-md bg-neutral-900 px-6 py-3 text-base font-semibold text-white hover:bg-neutral-700 disabled:cursor-not-allowed disabled:bg-neutral-400",
  secondary:
    "rounded-md border border-neutral-400 bg-white px-4 py-2 text-sm font-medium text-neutral-900 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:text-neutral-500",
  danger:
    "rounded-md border border-red-700 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60",
} as const;

/**
 * A form wired to an admin server action. Shows the action's error or success
 * message under the button and disables it while the request runs.
 */
export function ActionForm({
  action,
  children,
  label,
  pendingLabel,
  variant = "secondary",
  confirmText,
  className,
}: {
  action: (state: AdminActionState, formData: FormData) => Promise<AdminActionState>;
  children?: ReactNode;
  label: string;
  pendingLabel: string;
  variant?: keyof typeof buttonStyles;
  /** Ask "Are you sure?" with this text before submitting. */
  confirmText?: string;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, initial);

  return (
    <form
      action={formAction}
      className={className}
      onSubmit={(event) => {
        if (confirmText && !window.confirm(confirmText)) event.preventDefault();
      }}
    >
      {children}
      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className={`${buttonStyles[variant]} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900`}
      >
        {pending ? pendingLabel : label}
      </button>
      <p
        role={state.error ? "alert" : "status"}
        className={`mt-2 text-sm font-medium ${state.error ? "text-red-700" : "text-green-800"}`}
      >
        {state.error ?? state.message}
      </p>
    </form>
  );
}

"use client";

import { useActionState, type ReactNode } from "react";
import { orderActionButtonClasses } from "@/components/admin/catalog/styles";
import { IDLE, type ActionState } from "@/lib/forms/action-state";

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
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  children?: ReactNode;
  label: string;
  pendingLabel: string;
  variant?: keyof typeof orderActionButtonClasses;
  /** Ask "Are you sure?" with this text before submitting. */
  confirmText?: string;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, IDLE);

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
        className={`${orderActionButtonClasses[variant]} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive`}
      >
        {pending ? pendingLabel : label}
      </button>
      <p
        role={state.status === "error" ? "alert" : "status"}
        className={`mt-2 text-sm font-medium ${state.status === "error" ? "text-red-700" : "text-green-800"}`}
      >
        {state.message}
      </p>
    </form>
  );
}

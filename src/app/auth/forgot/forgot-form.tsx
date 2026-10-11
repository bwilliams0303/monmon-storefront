"use client";

import Link from "next/link";
import { useActionState } from "react";
import { inputClass, labelClass, linkClass, primaryButtonClass } from "@/components/admin/catalog/styles";
import { requestPasswordResetAction } from "@/lib/auth/password-reset/actions";
import { IDLE } from "@/lib/auth/password-reset/state";

export function ForgotForm() {
  const [state, formAction, pending] = useActionState(requestPasswordResetAction, IDLE);

  return (
    <form action={formAction} className="mt-6 space-y-4" noValidate>
      <div>
        <label htmlFor="email" className={labelClass}>
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={state.email}
          aria-invalid={state.fieldErrors?.email ? true : undefined}
          aria-describedby={state.fieldErrors?.email ? "email-error" : undefined}
          className={`${inputClass} mt-1`}
        />
        {state.fieldErrors?.email ? (
          <p id="email-error" className="mt-1 text-sm text-red-800">
            {state.fieldErrors.email}
          </p>
        ) : null}
      </div>

      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Sending..." : "Send code"}
      </button>

      <div aria-live="polite">
        {state.status === "sent" ? (
          <p className="rounded-md bg-green-50 p-3 text-sm text-green-900">
            {state.message}{" "}
            <Link href="/auth/reset" className={linkClass}>
              Enter your code
            </Link>
          </p>
        ) : null}
      </div>

      <p className="text-sm text-neutral-700">
        <Link href="/auth/login" className={linkClass}>
          Back to sign in
        </Link>
      </p>
    </form>
  );
}

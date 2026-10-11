"use client";

import Link from "next/link";
import { useActionState } from "react";
import { requestPasswordResetAction } from "@/lib/auth/password-reset/actions";
import { IDLE } from "@/lib/auth/password-reset/state";

const linkClass = "text-sage-700 underline underline-offset-2 hover:text-ink-900";

export function ForgotForm() {
  const [state, formAction, pending] = useActionState(requestPasswordResetAction, IDLE);

  return (
    <form action={formAction} className="mt-6 space-y-4" noValidate>
      <div className="space-y-2">
        <label htmlFor="email" className="label-caps block">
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
          className="input w-full"
        />
        {state.fieldErrors?.email ? (
          <p id="email-error" className="border-l-2 border-berry-700 pl-3 text-sm text-ink-900">
            {state.fieldErrors.email}
          </p>
        ) : null}
      </div>

      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? "Sending..." : "Send code"}
      </button>

      <div aria-live="polite">
        {state.status === "sent" ? (
          <p className="border border-line border-l-sage-700 bg-cream-200 p-4 text-sm text-ink-900">
            {state.message}{" "}
            <Link href="/auth/reset" className={linkClass}>
              Enter your code
            </Link>
          </p>
        ) : null}
      </div>

      <p className="text-sm text-ink-600">
        <Link href="/auth/login" className={linkClass}>
          Back to sign in
        </Link>
      </p>
    </form>
  );
}

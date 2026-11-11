"use client";

import Link from "next/link";
import { useActionState } from "react";
import { requestPasswordResetAction } from "@/lib/auth/password-reset/actions";
import { IDLE } from "@/lib/auth/password-reset/state";

const linkClass = "text-olive underline underline-offset-2 hover:text-olive-deep";

export function ForgotForm() {
  const [state, formAction, pending] = useActionState(requestPasswordResetAction, IDLE);

  return (
    <form action={formAction} className="mt-8 space-y-5" noValidate>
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
          <p id="email-error" role="alert" className="border-l-2 border-moss pl-3 text-small text-moss">
            {state.fieldErrors.email}
          </p>
        ) : null}
      </div>

      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? "Sending..." : "Send code"}
      </button>

      <div aria-live="polite">
        {state.status === "success" ? (
          <p className="border-l-2 border-sage bg-oat p-4 text-small text-moss">
            {state.message}{" "}
            <Link href="/auth/reset" className={linkClass}>
              Enter your code
            </Link>
          </p>
        ) : null}
      </div>

      <p className="text-small text-stone">
        <Link href="/auth/login" className={`${linkClass} inline-flex min-h-[44px] items-center`}>
          Back to sign in
        </Link>
      </p>
    </form>
  );
}

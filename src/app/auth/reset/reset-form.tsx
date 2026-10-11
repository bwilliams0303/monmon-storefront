"use client";

import Link from "next/link";
import { useActionState } from "react";
import { inputClass, labelClass, linkClass, primaryButtonClass } from "@/components/admin/catalog/styles";
import { resetPasswordAction } from "@/lib/auth/password-reset/actions";
import { IDLE } from "@/lib/auth/password-reset/state";

function Field(props: {
  id: string;
  label: string;
  type: string;
  autoComplete: string;
  error?: string;
  defaultValue?: string;
  inputMode?: "numeric";
  hint?: string;
}) {
  const { id, label, error, hint, ...input } = props;
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        name={id}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={`${inputClass} mt-1`}
        {...input}
      />
      {hint && !error ? (
        <p id={`${id}-hint`} className="mt-1 text-xs text-neutral-600">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-sm text-red-800">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ResetForm() {
  const [state, formAction, pending] = useActionState(resetPasswordAction, IDLE);
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="mt-6 space-y-4" noValidate>
      <Field id="email" label="Email" type="email" autoComplete="email" error={errors.email} defaultValue={state.email} />
      <Field
        id="code"
        label="Code from the email"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        error={errors.code}
      />
      <Field
        id="password"
        label="New password"
        type="password"
        autoComplete="new-password"
        error={errors.password}
        hint="At least 8 characters, with an uppercase letter, a lowercase letter, a number and a symbol."
      />
      <Field id="confirm" label="Confirm new password" type="password" autoComplete="new-password" error={errors.confirm} />

      <div aria-live="polite">
        {state.message ? <p className="rounded-md bg-red-50 p-3 text-sm text-red-900">{state.message}</p> : null}
      </div>

      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Saving..." : "Set new password"}
      </button>

      <p className="text-sm text-neutral-700">
        <Link href="/auth/forgot" className={linkClass}>
          Send a new code
        </Link>
      </p>
    </form>
  );
}

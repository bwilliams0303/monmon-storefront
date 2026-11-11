"use client";

import Link from "next/link";
import { useActionState } from "react";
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
    <div className="space-y-2">
      <label htmlFor={id} className="label-caps block">
        {label}
      </label>
      <input
        id={id}
        name={id}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={[error ? `${id}-error` : "", hint ? `${id}-hint` : ""].filter(Boolean).join(" ") || undefined}
        className="input w-full"
        {...input}
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-small text-stone">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="border-l-2 border-moss pl-3 text-small text-moss">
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
    <form action={formAction} className="mt-8 space-y-5" noValidate>
      <Field
        id="email"
        label="Email"
        type="email"
        autoComplete="email"
        error={errors.email}
        defaultValue={state.email}
      />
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
      <Field
        id="confirm"
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        error={errors.confirm}
      />

      <div aria-live="polite">
        {state.message ? (
          <p className="border-l-2 border-moss bg-oat p-4 text-small text-moss">{state.message}</p>
        ) : null}
      </div>

      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? "Saving..." : "Set new password"}
      </button>

      <p className="text-small text-stone">
        <Link
          href="/auth/forgot"
          className="inline-flex min-h-[44px] items-center text-olive underline underline-offset-2 hover:text-olive-deep"
        >
          Send a new code
        </Link>
      </p>
    </form>
  );
}

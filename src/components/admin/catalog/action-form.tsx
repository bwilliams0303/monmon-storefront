"use client";

import {
  cloneElement,
  createContext,
  isValidElement,
  startTransition,
  useActionState,
  useContext,
  useEffect,
  useId,
  useRef,
  type ReactElement,
  type ReactNode,
} from "react";
import { IDLE, type ActionState } from "@/lib/admin/catalog/parse";
import {
  dangerButtonClass,
  hintClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "./styles";

type FormContext = { state: ActionState; pending: boolean };
const Ctx = createContext<FormContext>({ state: IDLE, pending: false });

type Props = {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
  /** Clear the fields after a successful save (for "add" forms). */
  resetOnSuccess?: boolean;
  /** Hide the success/error line under the form (for tiny button forms). */
  quiet?: boolean;
};

/**
 * A form that runs a server action and shows its message and per-field errors.
 * The fields keep what the person typed when something goes wrong.
 */
export function ActionForm({ action, children, className, resetOnSuccess, quiet }: Props) {
  const [state, formAction, pending] = useActionState(action, IDLE);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (resetOnSuccess && state.status === "success") ref.current?.reset();
  }, [state, resetOnSuccess]);

  return (
    <Ctx.Provider value={{ state, pending }}>
      <form
        ref={ref}
        className={className}
        onSubmit={(event) => {
          event.preventDefault();
          const formData = new FormData(
            event.currentTarget,
            (event.nativeEvent as SubmitEvent).submitter,
          );
          startTransition(() => formAction(formData));
        }}
      >
        {children}
        {!quiet && state.message ? (
          <p
            role={state.status === "error" ? "alert" : "status"}
            className={`mt-3 text-sm font-medium ${
              state.status === "error" ? "text-red-700" : "text-green-800"
            }`}
          >
            {state.message}
          </p>
        ) : null}
      </form>
    </Ctx.Provider>
  );
}

type FieldProps = {
  label: string;
  name: string;
  hint?: string;
  children: ReactNode;
  className?: string;
};

/**
 * Label + input (passed as children) + the hint and the error the server returned for this field.
 * The input is marked invalid and points at the hint and error (aria-describedby) so a screen
 * reader reads them with the field.
 */
export function Field({ label, name, hint, children, className }: FieldProps) {
  const error = useContext(Ctx).state.fieldErrors?.[name];
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ");

  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
        ...(error ? { "aria-invalid": true } : {}),
      })
    : children;

  return (
    <div className={className}>
      <label className={labelClass}>
        {label}
        <span className="mt-1 block font-normal">{control}</span>
      </label>
      {hint ? (
        <p id={hintId} className={hintClass}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="mt-1 text-sm font-medium text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type ButtonProps = {
  children: ReactNode;
  pendingLabel?: string;
  variant?: "primary" | "secondary" | "danger";
  /** Ask "Are you sure?" before submitting. */
  confirm?: string;
  name?: string;
  value?: string;
  className?: string;
  ariaLabel?: string;
  /** Tooltip, for a button that shows only an icon. */
  title?: string;
};

const variants = {
  primary: primaryButtonClass,
  secondary: secondaryButtonClass,
  danger: dangerButtonClass,
};

export function SubmitButton({
  children,
  pendingLabel = "Saving...",
  variant = "primary",
  confirm,
  name,
  value,
  className,
  ariaLabel,
  title,
}: ButtonProps) {
  const { pending } = useContext(Ctx);
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending}
      aria-busy={pending}
      aria-label={ariaLabel}
      title={title}
      className={className ?? variants[variant]}
      onClick={(event) => {
        if (confirm && !window.confirm(confirm)) event.preventDefault();
      }}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}

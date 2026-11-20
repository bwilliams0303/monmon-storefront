// What a server action hands back to the form that called it. Pure (no server-only, no
// framework), so server actions, client forms and tests can all import it.

/** What every form-backed server action returns. A form may extend it with its own fields. */
export type ActionState = {
  status: "idle" | "success" | "error";
  message: string;
  /** Field name -> message, shown next to the field. */
  fieldErrors?: Record<string, string>;
};

/** The state a form starts in, before its first submit. */
export const IDLE: ActionState = { status: "idle", message: "" };

export const ok = (message: string): ActionState => ({ status: "success", message });

export const fail = (message: string, fieldErrors?: Record<string, string>): ActionState => ({
  status: "error",
  message,
  fieldErrors,
});

/** FormData -> plain object of strings (last value wins; files are ignored). */
export function formStrings(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

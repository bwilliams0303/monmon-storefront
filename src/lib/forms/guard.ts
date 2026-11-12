import "server-only";
import { reportError } from "@/lib/monitoring";
import { fail, type ActionState } from "./action-state";

const DEFAULT_MESSAGE = "Something went wrong on our side. Please try again in a moment.";

/**
 * Runs the body of a server action. Anything unexpected (database down, Stripe or S3 error...)
 * is reported to the server log under `label` and becomes a friendly error state instead of
 * a crash page.
 *
 * Call `requireAdmin()` and `redirect()` OUTSIDE this: they work by throwing, and the guard
 * would swallow them. Keep input parsing outside too.
 */
export async function guard<T>(
  body: () => Promise<T>,
  options: { label: string; message?: string },
): Promise<T | ActionState> {
  try {
    return await body();
  } catch (error) {
    reportError(error, { label: options.label });
    return fail(options.message ?? DEFAULT_MESSAGE);
  }
}

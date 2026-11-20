import { redactPath, redactText } from "./redact";
import { forwardToVendor } from "./vendor";

/** What we know about where the error happened. Never pass headers or cookies. */
export type ErrorContext = {
  /** Request path; any query string is dropped. */
  path?: string;
  method?: string;
  /** Next's route type: "render" | "route" | "action" | "proxy". */
  routeType?: string;
  /** Route file path, e.g. "/products/[slug]". */
  routePath?: string;
  /** Overrides `error.digest` when given. */
  digest?: string;
  /** What was being done, e.g. "Return 12: refund not saved". Ids only: no codes, emails or addresses. */
  label?: string;
};

/** One JSON line per error. Every key is always present (null when unknown) so log queries stay stable. */
export type ErrorReport = {
  level: "error";
  time: string;
  message: string;
  name: string | null;
  digest: string | null;
  path: string | null;
  method: string | null;
  routeType: string | null;
  routePath: string | null;
  stack: string | null;
};

const MAX_MESSAGE_CHARS = 1000;
const MAX_STACK_LINES = 25;
const MAX_STACK_CHARS = 4000;

function readString(value: unknown, key: string): string | null {
  if (typeof value !== "object" || value === null || !(key in value)) return null;
  const found = (value as Record<string, unknown>)[key];
  return typeof found === "string" && found !== "" ? found : null;
}

function describe(error: unknown): { name: string | null; message: string; stack: string | null } {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, stack: error.stack ?? null };
  }
  try {
    return { name: null, message: typeof error === "string" ? error : String(error), stack: null };
  } catch {
    return { name: null, message: "Non-error value thrown", stack: null };
  }
}

function clean(text: string, maxChars: number): string {
  const redacted = redactText(text);
  return redacted.length > maxChars ? `${redacted.slice(0, maxChars)}...` : redacted;
}

export function buildErrorReport(error: unknown, context: ErrorContext = {}): ErrorReport {
  const { name, message, stack } = describe(error);
  return {
    level: "error",
    time: new Date().toISOString(),
    message: clean(context.label ? `${context.label}: ${message}` : message, MAX_MESSAGE_CHARS),
    name,
    digest: context.digest ?? readString(error, "digest"),
    path: context.path ? redactPath(context.path) : null,
    method: context.method ?? null,
    routeType: context.routeType ?? null,
    routePath: context.routePath ? redactPath(context.routePath) : null,
    stack: stack
      ? clean(stack.split("\n").slice(0, MAX_STACK_LINES).join("\n"), MAX_STACK_CHARS)
      : null,
  };
}

/**
 * Records a server-side error as one structured JSON line on stderr and passes
 * it on to the vendor hook (vendor.ts), which forwards it to Sentry. Never throws: reporting must not
 * break the request that is already failing.
 */
export function reportError(error: unknown, context: ErrorContext = {}): void {
  try {
    const report = buildErrorReport(error, context);
    console.error(JSON.stringify(report));
    forwardToVendor(report);
  } catch {
    // Swallow: there is nowhere safer to report a failure of the reporter.
  }
}

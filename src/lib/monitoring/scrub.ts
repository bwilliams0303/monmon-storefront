import type { Breadcrumb, Event } from "@sentry/core";
import { redactPath, redactText } from "./redact";

/**
 * Last line of defence before anything leaves for Sentry. Server errors already arrive redacted
 * (report.ts), but the SDK also adds its own data (request, breadcrumbs, spans, browser events), so
 * everything goes through the same redaction rules as the logs and the parts that can carry
 * personal data are removed outright: user, IP, cookies, headers, request bodies, query strings.
 * Pure functions that never throw: a broken scrub must drop the event, never leak it.
 */

/** Data keys (breadcrumbs, spans) whose values can hold URLs with queries, SQL, hosts or personal data. */
const SENSITIVE_DATA_KEY = /url|query|header|cookie|body|statement|address|(^|[._-])ip($|[._-])|email|user|referr|target|host/i;
/** Keys that hold a URL or path: kept, but without the query string and fragment. */
const PATH_DATA_KEY = /^(url|from|to|http\.url|url\.full|url\.path|url\.original|http\.target|http\.route)$/i;

/** Redacts every string in a flat record; keeps numbers and booleans; drops nested values. */
function scrubData(data: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!data) return data;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "string") {
      if (PATH_DATA_KEY.test(key)) clean[key] = redactPath(value);
      else if (!SENSITIVE_DATA_KEY.test(key)) clean[key] = redactText(value);
    } else if (typeof value === "number" || typeof value === "boolean") {
      if (!SENSITIVE_DATA_KEY.test(key)) clean[key] = value;
    }
  }
  return clean;
}

function scrubStrings(record: Record<string, unknown> | undefined): void {
  if (!record) return;
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === "string") record[key] = redactText(value);
    else if (value !== null && typeof value === "object") delete record[key];
  }
}

export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  try {
    if (crumb.message) crumb.message = redactText(crumb.message);
    crumb.data = scrubData(crumb.data);
    return crumb;
  } catch {
    return null;
  }
}

/** Works for error events and transaction events. Returns null (drop) if scrubbing itself fails. */
export function scrubEvent<T extends Event>(event: T): T | null {
  try {
    const e = event as Event;
    if (e.message) e.message = redactText(e.message);
    if (e.logentry?.message) e.logentry.message = redactText(e.logentry.message);
    if (e.transaction) e.transaction = redactPath(e.transaction);

    for (const exception of e.exception?.values ?? []) {
      if (exception.value) exception.value = redactText(exception.value);
      for (const frame of exception.stacktrace?.frames ?? []) {
        delete frame.vars;
        if (frame.abs_path) frame.abs_path = redactPath(frame.abs_path);
        if (frame.filename) frame.filename = redactPath(frame.filename);
      }
    }

    if (e.breadcrumbs) {
      e.breadcrumbs = e.breadcrumbs.flatMap((crumb) => {
        const clean = scrubBreadcrumb(crumb);
        return clean ? [clean] : [];
      });
    }

    // Keep the method and the URL without its query. No headers, cookies, body or query string.
    if (e.request) {
      e.request = {
        ...(e.request.method ? { method: e.request.method } : {}),
        ...(e.request.url ? { url: redactPath(e.request.url) } : {}),
      };
    }
    delete e.user;
    delete e.server_name;
    scrubStrings(e.tags as Record<string, unknown> | undefined);
    scrubStrings(e.extra);

    const trace = e.contexts?.trace;
    if (trace?.data) trace.data = scrubData(trace.data) as typeof trace.data;
    for (const span of e.spans ?? []) {
      if (span.description) span.description = redactText(span.description);
      span.data = scrubData(span.data) as typeof span.data;
    }
    return event;
  } catch {
    return null;
  }
}

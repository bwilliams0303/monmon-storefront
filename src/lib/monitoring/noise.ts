import type { Event, EventHint } from "@sentry/core";

/**
 * Keeps the free Sentry quota (about 5,000 errors a month) for real problems. Everything here is
 * about errors that are not ours to fix: browser extensions, crawlers, flaky networks, old browsers.
 * Pure data and functions, so they are unit tested without the SDK.
 */

/** Next.js uses thrown errors for redirect() and notFound(). They are control flow, never failures. */
export function isNextControlFlow(...values: Array<string | null | undefined>): boolean {
  return values.some(
    (value) =>
      typeof value === "string" &&
      /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING)\b/.test(value),
  );
}

/** Messages that browsers raise without any bug in our code (browser only; on the server a failed fetch is real). */
export const IGNORE_ERRORS: Array<string | RegExp> = [
  // Harmless browser notices.
  /ResizeObserver loop (limit exceeded|completed with undelivered notifications)/,
  // Cross-origin script errors carry no message or stack: nothing to act on.
  /^Script error\.?$/,
  // Network blips on the shopper's side (Chrome, Firefox and Safari wordings) and cancelled requests.
  /^(TypeError: )?(Failed to fetch|NetworkError when attempting to fetch resource|Load failed|cancelled|The network connection was lost|network error|Network request failed)\.?$/i,
  /^AbortError\b/,
  /The operation was aborted/,
  /Non-Error promise rejection captured/,
  // In-app browsers (Facebook, Instagram) and reader or translation tools injecting scripts.
  /Java object is gone/,
  /window\.webkit\.messageHandlers/,
  /instantSearchSDKJSBridgeClearHighlight/,
  /Object Not Found Matching Id:\d+/,
  // Very old browsers that cannot parse modern JavaScript.
  /^SyntaxError: (Unexpected token|Unexpected identifier|Invalid or unexpected token|Unexpected end of input|Missing \) after argument list)/,
  /^SyntaxError: Use of const in strict mode/,
];

/** True when the message is one of the known browser noise messages above. */
export function isIgnoredMessage(message: string): boolean {
  return IGNORE_ERRORS.some((rule) => (typeof rule === "string" ? message.includes(rule) : rule.test(message)));
}

/** Errors whose stack comes from these scripts are not ours. */
export const DENY_URLS: RegExp[] = [
  /^chrome-extension:\/\//i,
  /^moz-extension:\/\//i,
  /^safari-(web-)?extension:\/\//i,
  /^ms-browser-extension:\/\//i,
  /^webkit-masked-url:/i,
  /^resource:\/\//i,
  /^file:\/\//i,
];

/** Crawlers, headless browsers and monitors run our scripts too; their errors are not shoppers' errors. */
export const BOT_USER_AGENT =
  /bot\b|crawl|spider|slurp|headless|lighthouse|pagespeed|gtmetrix|prerender|facebookexternalhit|bingpreview|phantomjs|puppeteer|playwright|selenium|python-requests|curl\/|wget\//i;

/** True for bot traffic and for redirect()/notFound() control flow. Everything else is left to ignoreErrors and denyUrls. */
export function dropClientEvent(event: Event, hint: EventHint | undefined, userAgent: string): boolean {
  if (BOT_USER_AGENT.test(userAgent)) return true;
  const original = hint?.originalException;
  const digest =
    typeof original === "object" && original !== null && "digest" in original
      ? String((original as { digest?: unknown }).digest)
      : undefined;
  return isNextControlFlow(
    digest,
    event.exception?.values?.[0]?.value,
    original instanceof Error ? original.message : undefined,
  );
}

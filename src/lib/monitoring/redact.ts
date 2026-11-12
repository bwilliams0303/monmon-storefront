/**
 * Scrubs text before it is logged. Error messages and stacks can carry
 * secrets (connection strings, tokens, one-time codes in URLs) and customer
 * emails; none of that may reach the logs. Pure functions, no imports, so this
 * is safe in both the Node.js and Edge runtimes.
 */

const REDACTED = "[REDACTED]";

/** Header, cookie and key names that hold secrets (matched case-insensitively). */
const SECRET_KEYS =
  "password|passwd|secret|token|authorization|cookie|set-cookie|api[_-]?key|access[_-]?key|session|otp|mm_id|mm_refresh|mm_auth_tx";

const PATTERNS: Array<[RegExp, string]> = [
  // Credentials inside connection strings: postgres://user:pass@host
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi, `$1${REDACTED}@`],
  // JSON Web Tokens (Cognito ID and refresh tokens).
  [/\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/g, REDACTED],
  // Authorization header values.
  [/\b(Bearer|Basic)\s+[\w.~+/=-]+/gi, `$1 ${REDACTED}`],
  // Stripe, Shippo and AWS key shapes.
  [/\b(?:sk|pk|rk|whsec)_(?:test_|live_)?[A-Za-z0-9]{8,}/g, REDACTED],
  [/\bshippo_(?:test|live)_[A-Za-z0-9]{8,}/g, REDACTED],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, REDACTED],
  // key=value, key: value and "key":"value" for secret-looking keys.
  [
    new RegExp(`(\\b(?:${SECRET_KEYS})["']?\\s*[:=]\\s*)(?:"[^"]*"|'[^']*'|[^\\s,;&]+)`, "gi"),
    `$1${REDACTED}`,
  ],
  // Stripe names the code in some errors: "An active promotion code with `code: SUMMER10` already exists".
  [/(`code:\s*)[^`]+`/gi, `$1${REDACTED}\``],
  // Query-string values (one-time codes, OAuth state, emails in links).
  [/([?&][^=\s&#"']+=)[^&\s#"']+/g, `$1${REDACTED}`],
  // UUIDs: the guest order page's view token (/orders/<uuid>) is its only authorization, so it
  // must never reach logs or Sentry through a path or URL. Order ids elsewhere are integers.
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, REDACTED],
  // Email addresses: keep the first character and the domain only.
  [/\b([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g, "$1***@$2"],
];

export function redactText(text: string): string {
  let out = text;
  for (const [pattern, replacement] of PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/** A request path without its query string or fragment, then redacted. */
export function redactPath(path: string): string {
  const withoutQuery = path.split(/[?#]/, 1)[0] ?? "";
  return redactText(withoutQuery);
}

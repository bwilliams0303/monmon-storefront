// Pure logic for the k6 load tests. No k6 imports here, so Vitest can test it
// (helpers.test.ts) and the k6 scripts can import it.

/**
 * A small absolute-URL parser. k6's JavaScript runtime has no global `URL`, so these helpers cannot
 * use it. Deliberately strict, because the target guard depends on it: anything with a username,
 * a backslash or an odd host character is not a URL here (so "https://staging.wearmonmon.com@evil.test"
 * is refused rather than misread). Returns null when `value` is not an absolute URL.
 */
export function parseUrl(value) {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(.*)$/i.exec(String(value).trim());
  if (!m) return null;
  const protocol = `${m[1].toLowerCase()}:`;
  const authority = m[2].toLowerCase();
  const hostPort = /^([a-z0-9.-]+)(?::(\d{1,5}))?$/.exec(authority);
  if (!hostPort) return null;
  const hostname = hostPort[1];
  const defaultPort = protocol === "https:" ? "443" : protocol === "http:" ? "80" : "";
  const port = hostPort[2] && hostPort[2] !== defaultPort ? `:${hostPort[2]}` : "";
  const origin = `${protocol}//${hostname}${port}`;
  const pathname = m[3] || "/";
  return { protocol, hostname, origin, pathname, href: `${origin}${pathname}${m[4]}` };
}

/** Hosts the load test may hit. Production (wearmonmon.com, www.wearmonmon.com) is NOT on it. */
const ALLOWED_HOSTS = ["staging.wearmonmon.com", "localhost", "127.0.0.1"];

/**
 * Decides whether a target URL is safe to load test.
 * Returns { ok: true, baseUrl } (no trailing slash) or { ok: false, error }.
 */
export function checkTarget(raw) {
  if (!raw) return { ok: false, error: "TARGET_URL is not set." };
  const url = parseUrl(raw);
  if (!url) return { ok: false, error: "TARGET_URL is not a valid URL." };
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, error: "TARGET_URL must start with https:// or http://." };
  }
  const host = url.hostname.toLowerCase();
  const allowed = ALLOWED_HOSTS.includes(host) || host.endsWith(".localhost");
  if (!allowed) {
    const production = host === "wearmonmon.com" || host === "www.wearmonmon.com";
    return {
      ok: false,
      error: production
        ? `Refusing to load test ${host}: that is PRODUCTION. Only staging.wearmonmon.com or localhost are allowed.`
        : `Refusing to load test ${host}. Only staging.wearmonmon.com, localhost and 127.0.0.1 are allowed.`,
    };
  }
  const isLocal = host !== "staging.wearmonmon.com";
  if (!isLocal && url.protocol !== "https:") {
    return { ok: false, error: "staging.wearmonmon.com must be used with https://." };
  }
  return { ok: true, baseUrl: url.origin, host, isLocal };
}

/** Paths the load test must never request (checkout, sign-in, forms, third-party callbacks, admin). */
const FORBIDDEN_PREFIXES = [
  "/admin",
  "/api",
  "/pulse",
  "/checkout",
  "/auth",
  "/account",
  "/contact",
  "/orders",
];

/** True when the path is one the journey may request. */
export function isSafePath(path) {
  return !FORBIDDEN_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}?`));
}

/** Pulls <loc> values out of a sitemap and returns them as same-site paths. */
export function pathsFromSitemap(xml) {
  const paths = [];
  const re = /<loc>\s*([^<\s]+)\s*<\/loc>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const raw = m[1].replace(/&amp;/g, "&");
    const url = parseUrl(raw);
    if (url) paths.push(url.pathname);
    else if (raw.startsWith("/")) paths.push(raw);
  }
  return paths;
}

/** Pulls same-site hrefs out of HTML as paths (no query or fragment). */
export function pathsFromHtml(html) {
  const paths = [];
  const re = /<a\s[^>]*?href\s*=\s*"([^"]+)"/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const href = m[1].replace(/&amp;/g, "&");
    if (!href.startsWith("/") || href.startsWith("//")) continue;
    paths.push(href.split(/[?#]/)[0]);
  }
  return paths;
}

/**
 * Sorts paths into the page types the journey uses. Duplicates removed, forbidden paths dropped.
 * Sitemap paths can be absolute-site paths; the base URL is added later by the caller.
 */
export function classifyPaths(paths) {
  const out = { collections: [], products: [], policies: [] };
  const seen = new Set();
  for (const path of paths) {
    if (seen.has(path) || !isSafePath(path)) continue;
    seen.add(path);
    if (/^\/collections\/[^/]+$/.test(path)) out.collections.push(path);
    else if (/^\/products\/[^/]+$/.test(path)) out.products.push(path);
    else if (/^\/policies\/[^/]+$/.test(path)) out.policies.push(path);
  }
  return out;
}

/**
 * Resolves a URL found in HTML against the page it came from. Handles what the site's HTML uses:
 * absolute URLs, "//host/path" and "/path". Anything else (data:, relative paths) returns null.
 */
function resolveUrl(value, baseUrl) {
  const raw = value.replace(/&amp;/g, "&").trim();
  const base = parseUrl(baseUrl);
  if (!base) return null;
  if (raw.startsWith("//")) return parseUrl(`${base.protocol}${raw}`);
  if (raw.startsWith("/")) return parseUrl(`${base.origin}${raw}`);
  return parseUrl(raw);
}

/**
 * True when a host may be fetched for an image: the target itself, an AWS CloudFront
 * distribution (the images CDN), or localhost (the local S3 emulator).
 */
function isImageHostOk(host, targetHost) {
  return (
    host === targetHost ||
    host.endsWith(".cloudfront.net") ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.endsWith(".localhost")
  );
}

/**
 * Finds the files a browser would download for a page, as absolute URLs.
 *  - css and js: same-origin only (stylesheets and scripts).
 *  - images: the first `max` <img src> values, same origin or the images CDN.
 * `sameOrigin` tells the caller whether to send the staging password with the request.
 */
export function extractAssets(html, pageUrl, maxImages = 6) {
  const page = parseUrl(pageUrl);
  if (!page) return [];
  const origin = page.origin;
  const targetHost = page.hostname;
  const css = [];
  const js = [];
  const images = [];

  const linkRe = /<link\s[^>]*>/gi;
  let m;
  while ((m = linkRe.exec(html)) !== null) {
    if (!/rel\s*=\s*"stylesheet"/i.test(m[0])) continue;
    const href = /href\s*=\s*"([^"]+)"/i.exec(m[0]);
    const url = href && resolveUrl(href[1], pageUrl);
    if (url && url.origin === origin) css.push(url.href);
  }
  const scriptRe = /<script\s[^>]*src\s*=\s*"([^"]+)"/gi;
  while ((m = scriptRe.exec(html)) !== null) {
    const url = resolveUrl(m[1], pageUrl);
    if (url && url.origin === origin) js.push(url.href);
  }
  const imgRe = /<img\s[^>]*?src\s*=\s*"([^"]+)"/gi;
  while ((m = imgRe.exec(html)) !== null && images.length < maxImages) {
    const url = resolveUrl(m[1], pageUrl);
    if (!url || !/^https?:$/.test(url.protocol) || !isImageHostOk(url.hostname, targetHost)) continue;
    if (!images.includes(url.href)) images.push(url.href);
  }

  const files = [...new Set([...css, ...js])].map((url) => ({ url, sameOrigin: true }));
  for (const url of images) files.push({ url, sameOrigin: parseUrl(url)?.origin === origin });
  return files;
}

/** Random think time between pages: 2 to 5 seconds. `random` is a 0..1 number. */
export function thinkTimeSeconds(random) {
  return 2 + random * 3;
}

/** Picks one item from a list with a 0..1 random number. */
export function pick(list, random) {
  return list[Math.min(list.length - 1, Math.floor(random * list.length))];
}

/** Which bucket an HTTP response falls into for the extra counters. */
export function classifyStatus(status) {
  if (status === 0) return "timeout";
  if (status === 401 || status === 403) return "auth";
  if (status === 429 || status === 503) return "throttle";
  if (status >= 500) return "server_error";
  return "ok";
}

/** k6 `stages` for each profile (durations are k6 strings). */
export function profileStages(profile) {
  switch (profile) {
    case "smoke":
      return [{ duration: "1m", target: 3 }];
    case "launch":
      return [
        { duration: "2m", target: 100 },
        { duration: "10m", target: 100 },
        { duration: "30s", target: 300 },
        { duration: "2m", target: 300 },
        { duration: "30s", target: 100 },
        { duration: "2m", target: 100 },
        { duration: "1m", target: 0 },
      ];
    case "viral": {
      const stages = [];
      for (const target of [100, 250, 500, 750, 1000]) {
        stages.push({ duration: "1m", target }); // ramp up
        stages.push({ duration: "2m", target }); // hold
      }
      stages.push({ duration: "2m", target: 0 });
      return stages;
    }
    default:
      return null;
  }
}

/** Page types the journey tags requests with (tag `page`). */
export const PAGE_TYPES = ["home", "collection", "product", "cart", "policy"];

/**
 * k6 thresholds for each profile. Page timings use the `kind:page` tag so assets do not count.
 * k6 only records a tagged breakdown when a threshold names it, so each page type and the assets
 * get a rule that always passes ("max>=0"): it exists only to make k6 report that breakdown.
 */
export function profileThresholds(profile) {
  const reportOnly = { "http_req_duration{kind:asset}": ["max>=0"] };
  for (const kind of PAGE_TYPES) reportOnly[`http_req_duration{page:${kind}}`] = ["max>=0"];
  const pageTime = ["p(95)<1500"];
  if (profile === "launch") {
    return { ...reportOnly, http_req_failed: ["rate<0.01"], "http_req_duration{kind:page}": pageTime };
  }
  if (profile === "viral") {
    // Finding the ceiling: these only report. The abort is a safety stop for a fallen-over site.
    return {
      ...reportOnly,
      http_req_failed: [
        "rate<0.01",
        { threshold: "rate<0.25", abortOnFail: true, delayAbortEval: "30s" },
      ],
      "http_req_duration{kind:page}": pageTime,
    };
  }
  return { ...reportOnly, http_req_failed: ["rate<0.01"], "http_req_duration{kind:page}": ["max>=0"] };
}

function ms(value) {
  return value === undefined ? "n/a" : `${Math.round(value)} ms`;
}

/** Builds the short plain-text summary from k6's end-of-test data. Contains no secrets. */
export function summaryText(data, profile, target) {
  const m = data.metrics ?? {};
  const count = (name) => m[name]?.values?.count ?? 0;
  const lines = [];
  lines.push(`Load test summary: profile "${profile}" against ${target}`);
  lines.push("");
  if (count("iterations") === 0) {
    // setup() failed (wrong password, site down, no products): no shopper ever ran, so the zeros
    // below would read like a pass.
    lines.push("THE TEST DID NOT RUN. It stopped during setup, before any shopper started.");
    lines.push("The reason is in the error message printed above or below this summary.");
    lines.push("");
    return lines.join("\n");
  }
  lines.push(`Requests:            ${count("http_reqs")}`);
  const failRate = m.http_req_failed?.values?.rate;
  lines.push(`Failed requests:     ${failRate === undefined ? "n/a" : (failRate * 100).toFixed(2) + "%"}`);
  lines.push(`Peak virtual users:  ${m.vus_max?.values?.max ?? "n/a"}`);
  lines.push("");
  lines.push("Problems (counts):");
  lines.push(`  5xx server errors:   ${count("mm_server_errors")}`);
  lines.push(`  429/503 throttles:   ${count("mm_throttled")}`);
  lines.push(`  401/403 refused:     ${count("mm_auth_errors")}`);
  lines.push(`  timeouts/no reply:   ${count("mm_timeouts")}`);
  lines.push("");
  lines.push("Page time by type (p95 is the time 95 of every 100 visits beat):");
  for (const kind of PAGE_TYPES) {
    const v = m[`http_req_duration{page:${kind}}`]?.values;
    if (!v) continue;
    lines.push(`  ${kind.padEnd(11)} median ${ms(v.med)}   p95 ${ms(v["p(95)"])}   max ${ms(v.max)}`);
  }
  const all = m["http_req_duration{kind:page}"]?.values;
  if (all) lines.push(`  ALL PAGES   median ${ms(all.med)}   p95 ${ms(all["p(95)"])}   max ${ms(all.max)}`);
  const asset = m["http_req_duration{kind:asset}"]?.values;
  if (asset) lines.push(`  assets      median ${ms(asset.med)}   p95 ${ms(asset["p(95)"])}`);
  lines.push("");
  const failed = [];
  for (const [name, metric] of Object.entries(m)) {
    if (!metric.thresholds) continue;
    for (const [rule, result] of Object.entries(metric.thresholds)) {
      const failedRule = typeof result === "object" ? result.ok === false : result === false;
      if (failedRule) failed.push(`${name}: ${rule}`);
    }
  }
  lines.push(failed.length === 0 ? "Thresholds: all passed." : `Thresholds FAILED:\n  ${failed.join("\n  ")}`);
  lines.push("");
  return lines.join("\n");
}

/** File-name safe timestamp, e.g. 2026-11-10T14-30-00Z. */
export function timestampForFile(date) {
  return date.toISOString().replace(/\.\d+Z$/, "Z").replace(/:/g, "-");
}

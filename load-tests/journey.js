// k6 load test: one shopper journey. Run it with scripts/load-test.sh (npm run load:smoke etc.),
// which sets TARGET_URL, PROFILE and STAGING_PASSWORD. See docs/LOAD_TESTING.md.
//
// What a virtual user does, over and over:
//   home -> a collection -> 1 to 3 product pages -> the cart page (empty) -> sometimes a policy page
// with 2 to 5 seconds of "think time" between pages. On its very first page it also downloads that
// page's CSS, JS and product images, like a real browser's first visit.
//
// Never touched: checkout, discount codes, contact form, newsletter, sign-in, reviews, /admin,
// /api/webhooks/*, /pulse. Add to cart is not in the journey: see docs/LOAD_TESTING.md.
//
// Why no tsconfig or ESLint changes: tsconfig only includes .ts/.tsx files, so this plain .js file
// (which imports k6 modules Node cannot resolve) is never type checked, and ESLint is happy with
// it. The pure logic lives in lib/helpers.js, which Vitest tests (lib/helpers.test.ts).
//
// The staging password is only ever sent as an Authorization header. It is never logged.

import http from "k6/http";
import encoding from "k6/encoding";
import { check, fail, sleep } from "k6";
import { Counter } from "k6/metrics";
import {
  checkTarget,
  classifyPaths,
  classifyStatus,
  extractAssets,
  pathsFromHtml,
  pathsFromSitemap,
  pick,
  profileStages,
  profileThresholds,
  summaryText,
  thinkTimeSeconds,
  timestampForFile,
} from "./lib/helpers.js";

const PROFILE = __ENV.PROFILE || "smoke";
const TARGET = checkTarget(__ENV.TARGET_URL);
const STAGES = profileStages(PROFILE);

// Refuse to start (before any request) on a bad target or profile.
if (!TARGET.ok) throw new Error(TARGET.error);
if (!STAGES) throw new Error(`Unknown PROFILE "${PROFILE}". Use smoke, launch or viral.`);

export const options = {
  stages: STAGES,
  thresholds: profileThresholds(PROFILE),
  gracefulRampDown: "30s",
  userAgent: "MonMonLoadTest/1.0 (k6)",
};

const serverErrors = new Counter("mm_server_errors");
const throttled = new Counter("mm_throttled");
const authErrors = new Counter("mm_auth_errors");
const timeouts = new Counter("mm_timeouts");

function authHeader() {
  const password = __ENV.STAGING_PASSWORD;
  if (!password) return null;
  return `Basic ${encoding.b64encode(`monmon:${password}`)}`;
}

/** One GET with tags and the extra counters. `auth` is only sent to the target's own origin. */
function get(url, page, kind, auth) {
  const headers = {};
  if (auth) headers.Authorization = auth;
  const res = http.get(url, { headers, timeout: "30s", tags: { page, kind } });
  switch (classifyStatus(res.status)) {
    case "timeout":
      timeouts.add(1);
      break;
    case "auth":
      authErrors.add(1);
      break;
    case "throttle":
      throttled.add(1);
      break;
    case "server_error":
      serverErrors.add(1);
      break;
  }
  return res;
}

export function setup() {
  const auth = authHeader();
  if (!TARGET.isLocal && !auth) {
    fail("STAGING_PASSWORD is not set. Put it in .env.loadtest (see docs/LOAD_TESTING.md).");
  }
  const base = TARGET.baseUrl;

  const home = http.get(`${base}/`, {
    headers: auth ? { Authorization: auth } : {},
    timeout: "30s",
    tags: { page: "setup", kind: "setup" },
  });
  if (home.status === 401 || home.status === 403) {
    fail(
      `The site refused the login (HTTP ${home.status}). Check that STAGING_PASSWORD in .env.loadtest is the current staging password.`,
    );
  }
  if (home.status !== 200) fail(`The home page returned HTTP ${home.status}, not 200. Is the site up?`);

  let paths = pathsFromHtml(String(home.body));
  const sitemap = http.get(`${base}/sitemap.xml`, {
    headers: auth ? { Authorization: auth } : {},
    timeout: "30s",
    tags: { page: "setup", kind: "setup" },
  });
  if (sitemap.status === 200) paths = paths.concat(pathsFromSitemap(String(sitemap.body)));

  let found = classifyPaths(paths);
  if (found.products.length === 0 && found.collections.length > 0) {
    // No products in the sitemap or on the home page: read the first collection page for them.
    const col = http.get(`${base}${found.collections[0]}`, {
      headers: auth ? { Authorization: auth } : {},
      timeout: "30s",
      tags: { page: "setup", kind: "setup" },
    });
    if (col.status === 200) found = classifyPaths(paths.concat(pathsFromHtml(String(col.body))));
  }
  if (found.collections.length === 0 || found.products.length === 0) {
    fail(
      `Found ${found.collections.length} collection page(s) and ${found.products.length} product page(s). ` +
        "The test needs at least one of each. Does the site have products?",
    );
  }
  console.log(
    `Target ${base}: ${found.collections.length} collections, ${found.products.length} products, ${found.policies.length} policy pages found.`,
  );
  return { base, auth, ...found };
}

// Per virtual user (each VU has its own copy of this variable).
let firstPageDone = false;

function loadAssets(html, pageUrl, data) {
  const files = extractAssets(html, pageUrl);
  if (files.length === 0) return;
  const requests = files.map((f) => ({
    method: "GET",
    url: f.url,
    params: {
      headers: f.sameOrigin && data.auth ? { Authorization: data.auth } : {},
      timeout: "30s",
      tags: { page: "asset", kind: "asset" },
    },
  }));
  for (const res of http.batch(requests)) {
    const bucket = classifyStatus(res.status);
    if (bucket === "timeout") timeouts.add(1);
    else if (bucket === "auth") authErrors.add(1);
    else if (bucket === "throttle") throttled.add(1);
    else if (bucket === "server_error") serverErrors.add(1);
  }
}

function visit(data, path, page) {
  const url = `${data.base}${path}`;
  const res = get(url, page, "page", data.auth);
  check(res, { [`${page} is 200`]: (r) => r.status === 200 }, { page });
  if (!firstPageDone && res.status === 200) {
    firstPageDone = true;
    loadAssets(String(res.body), url, data);
  }
  sleep(thinkTimeSeconds(Math.random()));
}

export default function journey(data) {
  visit(data, "/", "home");
  visit(data, pick(data.collections, Math.random()), "collection");

  const productViews = 1 + Math.floor(Math.random() * 3);
  for (let i = 0; i < productViews; i++) visit(data, pick(data.products, Math.random()), "product");

  // The cart page is an empty cart: adding to the cart is a browser-side action (see docs).
  if (Math.random() < 0.6) visit(data, "/cart", "cart");
  if (data.policies.length > 0 && Math.random() < 0.2) visit(data, pick(data.policies, Math.random()), "policy");
}

export function handleSummary(data) {
  const stamp = timestampForFile(new Date());
  const base = `load-test-results/${PROFILE}-${stamp}`;
  const text = summaryText(data, PROFILE, TARGET.baseUrl);
  // Only metrics go in the JSON file: nothing from the environment, so no password can leak.
  const json = JSON.stringify({ profile: PROFILE, target: TARGET.baseUrl, metrics: data.metrics }, null, 2);
  return {
    [`${base}.json`]: json,
    [`${base}.txt`]: text,
    stdout: `\n${text}\nSaved: ${base}.json and ${base}.txt\n`,
  };
}

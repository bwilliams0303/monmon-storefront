> **Status: not built. Decided 2026-11-13 (owner): leave it for now.**
> This is the design for serving the content pages (About, policies, help, 404) from the CDN instead
> of rebuilding them for every visitor. It was written during the speed work of 2026-11-13 and set
> aside because the gain is small: those 13 pages already take about 6 ms on the server and never
> read the database, and keeping one server warm (done the same day) removes the cold start for
> every page. Pick it up after launch if content pages ever feel slow. Everything below was true of
> `development` at `20b9241`; re-check the code and the installed Next, SST and OpenNext versions
> before building from it. Do not build it without all four guards in section 3.

# Static content pages: design

Status: design only. Nothing in the repository was changed. Written 2026-11-13 against the
`perf/speed-audit` worktree (`.claude/worktrees/perf-audit`, commit 20b9241, same as `development`).

Versions read on disk: Next 16.4.2, React 19.3.1 (`package.json`), SST 4.17.2, which builds with
OpenNext `@opennextjs/aws` 3.9.14 (`.sst/platform/src/components/aws/nextjs.ts:16`, copy found in
`~/.npm/_npx/14c54f60de428cd4/node_modules/@opennextjs/aws`). There is no `open-next.config.ts`
in the repo, so OpenNext runs on its defaults.

Labels used below: **[read]** means I read it in code or saw it in a local run. **[inferred]**
means it follows from what I read but I did not see it happen. **[unverified]** means I could not
check it from anything on disk.

---

## 0. Summary

**Recommendation:** option (a), kept small. Remove `force-dynamic` from the root layout. Move the
three per-visitor parts of the header (the cart count, the account link, the welcome offer) to the
browser, driven by two small cookies that scripts can read and that hold nothing secret. Mark every
page that reads the database as `force-dynamic` itself. Add four guards so nothing cacheable can
ever carry `Set-Cookie` or vary by visitor. Do it **before launch**, while production has no real
customer sessions or carts.

**Be clear about the size of the win.** It is small:

- 12 content pages plus the 404 page become static. Every store page stays dynamic (the owner's rule).
- Content pages already cost about 6 ms of warm server time and **never open a database connection
  today**: the header reads only cookies. So the Neon saving is zero.
- The Lambda bill saving is about $0.30 per million content-page views. That is noise at this size.
- The real gain is speed and resilience for those 13 pages and their link prefetches. After the
  first request at each CloudFront edge they are served from cache in tens of milliseconds,
  skipping Lambda entirely, cold start included (1.9 to 2.7 s today when no warm instance exists).
  With `warm: 1` on production, cold starts already become rare, which shrinks this gain further.
- The change also has a safety upside: after it, **no page's HTML contains anything about the
  visitor**, so a caching mistake later cannot leak one visitor's header state to another.

If the team has little time before launch, skipping this is a reasonable call. The store pages,
where the 60 ms and the database wake-ups are, are untouched by any safe version of it.

---

## 1. Options compared

### (a) Static content pages, visitor parts of the header in the browser (recommended)

How the header learns about the visitor. I compared three ways:

| Way | Cost per page view | Signed-in first paint | Verdict |
|---|---|---|---|
| Small JSON route (`/api/header-state`, `no-store`) | One Lambda call per page view (or per tab). Can hit a cold Lambda, so the badge can arrive 2 s late | Default, then updates when the call returns | Rejected: puts a Lambda call back on every static page, which is what we are removing |
| Suspense with a dynamic hole | Needs Cache Components (option b) | n/a | Rejected with (b) |
| **Readable marker cookies**, read in the browser | **Zero**: no request, no Lambda, no database | Default for one frame, then the real state straight after hydration | **Chosen** |

The session cookies (`mm_id`, `mm_refresh`) and the cart cookie (`mm_cart`) are `httpOnly`
(`src/lib/auth/cookies.ts:14-20`, `src/lib/cart/store.ts:35-41`) and must stay that way. So two
new, **non-secret**, script-readable cookies are added next to them:

| Cookie | Value | Written by | Cleared by | Lifetime |
|---|---|---|---|---|
| `mm_signed_in` | `1` | `writeSessionCookies` when it writes a refresh token (`src/lib/auth/cookies.ts:24`) | `clearSessionCookies` (`:35`) | 30 days, same as `mm_refresh` |
| `mm_cart_n` | item count, e.g. `3` | `writeCart` (`src/lib/cart/store.ts:28`) | `writeCart([])` | same as the cart cookie |

Both: `SameSite=Lax`, `Secure` in production, `path=/`, **not** `httpOnly`. A visitor who edits
them only fools their own header: `mm_signed_in=1` with no session leads to `/account`, which the
proxy already sends to sign-in; a wrong count changes only their own badge. Every place that writes
these cookies today is a route handler or a server action (POST), never a page render.

### (b) Cache Components / Partial Prerendering

Next 16.4.2 supports it (`node_modules/next/dist/docs/01-app/02-guides/migrating-to-cache-components.md`,
`keeping-pages-static.md`). It does not fit this stack or this goal:

1. **It does not stop Lambda running.** With a Suspense hole, the static shell and the per-visitor
   part are delivered in the same response from the server. Serving the shell from the CDN and
   filling the hole separately needs "PPR resuming" or "edge stitching" from the platform
   (`02-guides/deploying-to-platforms.md:28,43,57`). Nothing in OpenNext 3.9.14 on disk does this.
   It only passes a `postponed` field through the cache (`adapters/cache.js:119`) and knows the
   `x-nextjs-postponed` header name (`core/routing/cacheInterceptor.js:23`). I treat it as
   **unsupported** for CDN-cached shells. Pages with holes would still run Lambda per visitor,
   with `no-store`.
2. **Migration is large and risky right before launch.** With the flag on, every `dynamic` or
   `revalidate` export becomes a build error (`migrating-to-cache-components.md:74`). A
   `new Date()` during prerender is a build error too (`:101`), and `src/lib/holiday-shipping.ts:41`
   calls `new Date()`. Every database read would need `use cache` or Suspense decisions, and
   "stock must always be fresh" makes `use cache` on stock a hazard in itself.
3. For pages with no holes, (b) gives the same result as (a).

Not recommended now. Worth revisiting after launch if SST/OpenNext gain PPR resuming.

### (c) Keep rendering dynamic, cache at CloudFront only

This means sending `Cache-Control: public, s-maxage=...` on content pages that are still rendered
per request. It is **strictly worse** than (a):

- Today those pages' HTML contains per-visitor header state (cart count, Sign in vs Account, the
  welcome popup or not). Caching them as they are **would leak** one visitor's state to everyone
  else. Fixing that needs exactly the browser-side header work from (a).
- Next sets `private, no-cache, no-store` itself on dynamic pages, so the header would have to be
  forced from the proxy or `next.config.ts`, fighting the framework.
- The cache lifetime would be a guess, not "until the next deploy".

Not recommended.

---

## 2. What happens to a static page on this stack

### Build and storage [read]

- `next build` writes static pages to `.next/server/app/<route>.html`, `.rsc` and `.meta`. In an
  experiment build (below), `about.meta` holds only `x-nextjs-stale-time`, `x-nextjs-prerender` and
  `x-next-cache-tags: _N_T_/layout,...` headers, with no `set-cookie`.
- OpenNext copies them into `.open-next/cache`. SST uploads that folder to the site bucket under
  `_cache` (`nextjs.ts:767-770`, `isrCache`), **not** to the static assets that CloudFront serves
  from S3. Only `.open-next/assets` (public files and `/_next/static`) goes there
  (`nextjs.ts:758-765`). The CloudFront router sends a path to S3 only if it is in that asset list
  (`.sst/platform/src/components/aws/ssr-site.ts:1792-1819` builds the list;
  `router.ts:2749-2762` checks it).
- So **a static page is served by the server Lambda** whenever CloudFront does not have it cached.
  The Lambda reads it from S3 (`CACHE_BUCKET_NAME`, `CACHE_BUCKET_KEY_PREFIX: "_cache"`,
  `nextjs.ts:664-674`) and does not render it.

### Does `src/proxy.ts` still run? [read]

- With no `open-next.config.ts`, `middleware.external` is false, so the proxy is **bundled into the
  server function** (OpenNext `build/createServerBundle.js:103-106`, `build/generateOutput.js:62`).
  It does not run at the edge.
- On every request that reaches Lambda, OpenNext's routing runs the proxy **before** anything is
  served from cache (`core/routingHandler.js:74`; cache interception, off by default, comes later at
  `:158`). The proxy's response headers are merged into the page's headers (`:91-94`, `:168`).
  So on a CloudFront **miss**: the origin lock, then the page from S3.
- On a CloudFront **hit**: no Lambda and no proxy. Only the CloudFront Functions run: viewer-request
  (staging password, origin header, SST router) and viewer-response (nosniff and HSTS),
  `infra/edge-code.ts`.

### Cache-Control it is served with [read, local `next start`]

In an experiment build with the header stubbed (section 6), `/about`, `/policies/privacy` and
`/auth/forgot` came back with:

```
Cache-Control: s-maxage=31536000
x-nextjs-cache: HIT
x-nextjs-prerender: 1
Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding
```

No `Set-Cookie`, all security headers and the CSP present. The body was **byte-identical** with and
without `mm_id`/`mm_refresh`/`mm_cart` cookies (same md5). OpenNext may adjust this header
(`core/routing/util.js:207-242`, `:306-339`, applied at `:351-354`), so expect
`s-maxage=31536000` and possibly `stale-while-revalidate=2592000` on staging **[inferred]**.
Dynamic pages and the 404 page keep `private, no-cache, no-store, max-age=0, must-revalidate`
**[read]**.

### What CloudFront keys on [read]

SST's server cache policy (`ssr-site.ts:877-902`):

- default TTL 0, max 1 year, min 0. So CloudFront caches only when the response says
  `s-maxage`/`max-age`, which static pages do and dynamic pages do not.
- **Cookies: not in the key** (`cookieBehavior: "none"`). Headers in the key: only
  `x-open-next-cache-key` and `x-forwarded-host`. **All query strings** are in the key.
- `x-open-next-cache-key` is an md5 of the `rsc`, `next-router-prefetch`,
  `next-router-state-tree`, `next-url` and `x-prerender-revalidate` headers
  (`router.ts:2834-2853`). So HTML and RSC (client navigation) responses are cached separately.
- Origin request policy: `Managed-AllViewerExceptHostHeader` (`ssr-site.ts:1017`), so **all
  cookies are still forwarded to Lambda** on a miss, even though they are not in the key.
- Only `GET` and `HEAD` are cached (`ssr-site.ts:1013`). Server actions are POSTs and are never
  cached.

Two consequences:

1. A cached page is served to everyone regardless of their cookies. That is exactly why the HTML
   must not depend on cookies, and why a cached response must never carry `Set-Cookie`.
2. `/about?utm_source=x` is its own cache entry, so the first such hit goes to Lambda. That is
   still cheap: the page comes from S3, with no render and no database.

### Invalidation on deploy [read]

- SST creates a CloudFront invalidation of `/*` whenever the build id changes. Defaults are
  `paths: "all"` and `wait: false` (`ssr-site.ts:1934-1949`). The version includes the server code
  hash (`:1911-1916`, `:1963-1965`), so every deploy invalidates.
- It runs after the assets and the KV routes are uploaded (`:2027`), and after the new server
  function exists, since its version depends on that function's code hash.
- Old `/_next/static` files are not purged (`assets.purge` defaults to false, `ssr-site.ts:818`).
  So a page cached a moment before the invalidation still loads its scripts.
- 1 path per deploy; 1,000 free invalidation paths a month.
- **`revalidatePath` does not invalidate CloudFront.** OpenNext's CDN invalidation override
  defaults to a no-op (`core/resolve.js:115-121`, `overrides/cdnInvalidation/dummy.js`). So
  `revalidatePath("/", "layout")` from the admin (`src/lib/admin/catalog/action-utils.ts:27`) will
  not refresh cached static pages. That is harmless here, because no static page shows database
  data. It does mean **content changes reach visitors only through a deploy**, which is already
  true because content is code.

---

## 3. The cookie-leak hazard (the important part)

### Who can set cookies, and where [read]

| Code | Cookies | Runs on | Can it touch a cached response? |
|---|---|---|---|
| `src/proxy.ts` | **none** (it only returns `next()`, a 403 or a redirect, all with no cookies) | every non-static request | It is the only code that runs on a GET of a static page, so **it must never set a cookie**. Today it doesn't. |
| `src/lib/auth/cookies.ts` (`writeSessionCookies`, `clearSessionCookies`, `writeAuthTx`, `clearAuthTx`) | `mm_id`, `mm_refresh`, `mm_auth_tx` | route handlers `/auth/callback`, `/auth/refresh`, `/auth/logout`, `/auth/login/start`; `getSession()` in route handlers and server actions (`src/lib/auth/dal.ts:40-45`; inside a page render the write throws and is swallowed) | No: dynamic routes and POSTs, `no-store` |
| `src/lib/cart/store.ts` | `mm_cart`, `mm_discount`, free-bandana cookie | server actions only (`src/lib/cart/actions.ts`, `discount-actions.ts`, `checkout/actions.ts`) | No: POST |
| `src/lib/checkout/pending.ts` | `pending_checkout` | checkout server action; `/checkout/cancel` route | No |
| `/auth/logout`, `/auth/login/start` | `mm_dev_signed_out` (dev only) | route handlers | No |
| Next.js itself | none on static pages | | No |
| `next.config.ts` `headers()` | security headers only (`src/lib/security-headers.ts:136-145`) | every Lambda response | No `Set-Cookie` |

**Finding:** today, no response that would become cacheable can carry `Set-Cookie`. The only
code on the path of a static GET is the proxy, which sets no cookies. A static page cannot write
cookies, because cookies can only be written in route handlers and server actions. I confirmed in
a local production build that static pages return no `Set-Cookie` and identical bodies whatever
cookies are sent.

**The hazard is future code.** For example, someone adds "refresh the session in the proxy" (a
common Next pattern, and the comment at `src/lib/auth/dal.ts:24-25` already hints at it), or sets a
tracking or AB cookie in the proxy. OpenNext would merge that `Set-Cookie` into the static page's
headers (`core/routingHandler.js:91-94`). CloudFront would then cache it, because cookies are
forwarded to the origin, and could replay **one visitor's session cookie to every later visitor**
for up to a year. That CloudFront caches and replays `Set-Cookie` when cookies are forwarded is
**[unverified]** from disk (it is AWS behaviour, not code here). The design treats it as real.

### Guards the design requires (all four, each with tests)

- **G1. The proxy never sets cookies.**
  - Unit test (`src/proxy.test.ts`): run `proxy()` for every path in the static list plus `/`,
    `/cart`, `/account` and `/admin`, with every mix of `mm_id`, `mm_refresh`, `mm_cart` and no
    cookies. Assert that `response.headers.get("set-cookie")` is null and
    `response.cookies.getAll()` is empty.
  - Plus a source tripwire: `src/proxy.ts` must not contain `cookies.set` or `cookies.delete`. The
    comment above it must say why.
- **G2. Build-output check (CI, after `npm run build`)**, as a script such as
  `scripts/check-static-output.mjs`, run in both CI jobs right after the build:
  - The set of HTML routes in `.next/prerender-manifest.json` must **equal** a checked-in list,
    `STATIC_ROUTES` in `src/lib/static-routes.ts`. This catches a database page silently becoming
    static, which bakes stock into a page cached for a year. **This really happens:** removing the
    layout's `force-dynamic` makes `/` prerender, as the experiment showed. It also catches a
    content page silently becoming dynamic.
  - No `.meta` file under `.next/server/app` may contain a `set-cookie` header.
  - No static `.html` may contain `href="/account"`. The header must render the signed-out default.
- **G3. e2e against `next start`** (`e2e/static-pages.spec.ts`, runs in CI's e2e job):
  - For each static path: fetch it with session and cart cookies and without them. Assert identical
    bodies, no `set-cookie`, and `cache-control` containing `s-maxage`.
  - For `/`, `/collections/all`, `/products/<seed>`, `/search`, `/cart`, `/contact` and `/account`:
    assert `cache-control` contains `no-store`.
- **G4. Cookie writers stay in their place** (unit, in the style of
  `src/lib/admin/admin-guard.test.ts`):
  - Walk `src`. Any file calling `.set(` or `.delete(` on `cookies()` or `response.cookies` must be
    a `route.ts`, a `"use server"` file, or one of the helper modules on an allowlist
    (`src/lib/auth/cookies.ts`, `src/lib/cart/store.ts`, `src/lib/checkout/pending.ts`).
  - `src/proxy.ts` and anything under `src/components/` must never be on that list.

Anything touching a session stays `private, no-store`. Every route that writes a session or cart
cookie is a route handler or server action, which Next marks dynamic and `no-store`. G3 asserts it
for the main ones. The proxy's redirects already add `Cache-Control: no-store`
(`src/proxy.ts:20,49`).

### The reverse hazard: a signed-in visitor sees cached "signed-out" state

After the change, **no HTML anywhere holds visitor state**, so a cached page cannot be wrong for a
particular visitor. Every visitor gets the same neutral header, and the browser fills it in. The
remaining risk is the welcome popup:

- It must never show to a signed-in visitor. It already renders nothing on the server and on the
  first browser render, and decides only in an effect (`src/components/welcome-popup.tsx:57-62`).
  The effect will check `mm_signed_in` first, so a signed-in visitor with the marker never sees it.
- **Gap:** a session created **before** the marker existed has no marker, so that visitor would see
  the popup and a "Sign in" link until their next sign-in or refresh.
  - Production has no customer sign-in during prelaunch (only the signup page). So shipping this
    before launch means no real customer is ever in that state.
  - On staging the team signs out and in once.
  - The dev sign-in override is handled separately (section 5).

### Staging password, origin lock, prelaunch [read]

- **Staging password:** checked in the viewer-request CloudFront Function
  (`infra/edge-code.ts:20-49`). Viewer-request functions run on every viewer request, before the
  cache is consulted (AWS behaviour, **[inferred]** from how CloudFront Functions are documented,
  not from code here). So a cached page still needs the password. The 401 is built at the edge
  with `no-store` and is never cached.
- **Origin lock:** it protects the public Lambda function URL. A cached page is only ever served by
  CloudFront, after the viewer-request function. Calling the Lambda URL directly still runs the
  proxy and still gets 403. Caching opens no bypass.
- **Prelaunch on `main`:** the redirect lives in the proxy on `main` and sets
  `Cache-Control: no-store` (`git show origin/main:src/proxy.ts`, lines 25 and 37-38). CloudFront
  never caches it.
  - The proxy runs before the static page is served (above), so the redirect wins on a miss.
  - Pages allowed during prelaunch (the policies) may be cached. That is fine, because they are
    the same for everyone.
  - The launch deploy invalidates `/*`.
  - When `development` is merged into `main`, re-run G1 against `main`'s proxy.
- **Security headers and CSP on cached responses:** they come from `next.config.ts` `headers()`.
  They are on the Lambda response, so CloudFront caches and replays them with the page **[read]**:
  present in the local run. The CSP has no per-request nonce (`src/lib/security-headers.ts:7-9`),
  so static pages lose nothing. HSTS and nosniff are also added at the edge (`infra/edge-code.ts:64-73`).

---

## 4. Build-time vs run-time values

SST passes the site's `environment` (`infra/web.ts`) into the build command:
`process.env` plus `environment` (`.sst/platform/src/components/base/base-ssr-site.ts:103-106`)
**[read]**. CI's builds have no `APP_STAGE` and no secrets.

| Value | Used on static pages? | In SST deploy build | In CI build | If baked | Handling |
|---|---|---|---|---|---|
| `APP_STAGE` / `isIndexable()` (robots `noindex`) | yes, layout `generateMetadata` | yes, correct stage | unset, so treated as development: `noindex` | Correct per stage, because each stage builds its own bundle. Staging stays `noindex` (the experiment HTML had `noindex, nofollow`) | Bake. Update the layout comment (`layout.tsx:43`). `robots.ts` stays `force-dynamic` |
| `siteUrl()` / `NEXT_PUBLIC_SITE_URL` (metadataBase, OG URLs) | yes | yes | localhost fallback | Correct per stage. A domain change needs a deploy (already true: inlined for the browser) | Bake |
| `isStoreClosed()` (announcement bar) | yes, layout | yes (`STORE_CLOSED`, `PAYMENTS_TEST_MODE`, `APP_STAGE` are in `environment`) | development, so open | Static pages show the value at build time; dynamic pages show it at run time. Both come from the same deploy, so they match. Opening checkout (`productionCheckoutOpen`) is an infra change, i.e. a deploy, which rebuilds and invalidates | Bake. Note in `src/lib/stage.ts` that flipping it needs a deploy, which it already does |
| Christmas order-by notice (`christmasShippingNotice()`, date-based) | **no**: only `catalog-listing.tsx:64` and `cart/page.tsx:344`, both dynamic | n/a | n/a | n/a | Stays dynamic. `policies/shipping` uses only the fixed labels `CHRISTMAS_SHIPPING.*CutoffLabel`, which do not depend on the date |
| Gift Guide link (`src/lib/nav.ts`) | yes | constant | constant | Removing it after the holidays needs a deploy, as today | Bake |
| Free-shipping message in the announcement bar | yes | constant (`STORE_CONFIG`) | constant | none | Bake |
| Turnstile site key, contact form token | `/contact` only | | | A token baked at build would break the time-to-submit check | `/contact` stays dynamic (it reads `searchParams` and issues a token per visit, `src/app/contact/page.tsx:14-24`) |

e2e note: `e2e/stage-modes.spec.ts` changes the stage through the environment at **run time**. It
only visits dynamic pages (`/`, product, cart), so it keeps working. A future spec that checks a
static page under a different stage must build with that environment too.

---

## 5. Header and shared parts after the change

New pieces:

- `src/lib/visitor-hint.ts`: a client module. `readVisitorHint()` parses `document.cookie` into
  `{ signedIn, cartCount }`. `useVisitorHint()` uses `useSyncExternalStore`:
  - `getServerSnapshot` returns `{ signedIn: false, cartCount: 0 }`, so server and hydration agree
    and there is no hydration mismatch;
  - `getSnapshot` reads the cookies, cheap and cached by the raw string;
  - it subscribes to a `mm:visitor-changed` window event, `focus`, `visibilitychange`, `pageshow`
    (back/forward cache), and `cookieStore` `change` where the browser has it.
  - `notifyVisitorChanged()` fires the event.
- The server parts of `SiteHeader` become a small client island, `HeaderVisitorLinks` (the account
  icon link, the cart link and badge, and the account entry passed to `MobileMenu`). The logo, nav
  and search stay server-rendered and static.
- `WelcomeOffer` (the server wrapper) is removed. The layout renders `<WelcomePopup>` directly, and
  its first effect returns early when `useVisitorHint().signedIn`.

| Part | Server HTML (same for everyone) | After hydration | Signed-out first paint | Signed-in first paint | Layout shift |
|---|---|---|---|---|---|
| Account icon (desktop) | icon linking to `/auth/login`, label "Sign in" (screen-reader text) | `mm_signed_in`: link becomes `/account`, label "Account" | final | same icon; only the href and hidden label change one frame later | none: same icon, same box |
| Account entry in the phone menu | "Sign in" | "Account" | final | correct before anyone can open the menu, which needs JS | none |
| Cart badge | no badge, label "Cart" | `mm_cart_n > 0`: badge and "Cart, 3 items" | final for an empty cart | the badge pops in after hydration (typically under 100 ms) | none: the badge is `absolute` inside the 44px icon (`site-header.tsx:72-79`) |
| Welcome popup | nothing | signed out: banner straight away if snoozed, otherwise popup after 4 s (unchanged). Signed in: nothing | unchanged | **never shows** | unchanged (the banner already appears after hydration today) |
| Announcement bar, Join band | unchanged (already client, path-based) | unchanged | | | |

**Cart count updates:**

- After add to cart: `CartAddButton` calls `notifyVisitorChanged()` when the action resolves
  (`src/components/cart-add-button.tsx:28-31`). The `Set-Cookie` on the action's POST response has
  already updated `mm_cart_n`.
- After the cart page's server actions (`setQuantityAction`, `removeFromCartAction`,
  `addBandanaAction`, all calling `refresh()`, `src/lib/cart/actions.ts`): the refresh re-renders
  the client tree, and `getSnapshot` re-reads the cookie on render. The event is a backstop.
  - **Coordination:** the team making the cart optimistic must call `notifyVisitorChanged()` after
    each cart action settles. One line. Tell them.
- After checkout clears the cart (`src/lib/checkout/actions.ts:133`): `writeCart([])` deletes
  `mm_cart_n`, and the next page shows no badge.
- After sign-in or sign-out: these are full redirects through route handlers, so the next page load
  reads the new marker.
- `revalidatePath("/", "layout")` in the admin no longer matters to the header.

**Dev sign-in override** (`DEV_AUTH_USER`, `src/lib/auth/dev.ts`): it signs every request in with
no cookies at all, so the browser cannot see it. The e2e test "never shows for a signed-in visitor"
(`e2e/welcome-popup.spec.ts:153-161`) depends on it. Handling:

- The layout passes `devSignedIn={devAuthEnabled()}` to the client. `devAuthEnabled()` reads only
  env, no cookies (`dev.ts:51-53`), and is **always false in `next build`** (`NODE_ENV=production`),
  so it cannot leak into static output.
- `mm_dev_signed_out` becomes script-readable (dev-only, value `1`, `src/app/auth/logout/route.ts:52`).
- Signed in = `mm_signed_in || (devSignedIn && !mm_dev_signed_out)`.

**JavaScript disabled:** the header always shows "Sign in" with no badge. The cart link, the cart
page and checkout still work (the cart page is dynamic and server-rendered). A signed-in visitor
without JS who clicks "Sign in" lands on the sign-in page. That is acceptable and should be written
down.

**Policy page:** both new cookies must be added to `SITE_COOKIES` (`src/lib/policies/cookies.ts:44`).
The existing unit test fails if a cookie is missing from the policy.

**e2e specs that assert header state:**

- `e2e/cart.spec.ts:13-39` (badge text "1 item", "3 items", back to "Cart");
- `e2e/welcome-popup.spec.ts` (all of it, including signed-in);
- `e2e/sale-prices.spec.ts:152` (the layout box of the icon nav; it should be unaffected);
- `e2e/sticky-header.spec.ts` (bar heights, unaffected).

They must keep passing unchanged. Playwright's auto-waiting covers the one-frame update.

---

## 6. Which pages end up static

From an experiment build. It used a scratch copy with the layout's `force-dynamic` removed, the
header's cookie reads stubbed and `force-dynamic` added to `/`, built with no secrets like CI.
Without that last line the build **failed prerendering `/`** on the missing `DATABASE_URL`. In
SST's deploy build, where `DATABASE_URL` is present, it would have **succeeded and baked the home
page's stock into a page cached for a year**.

| Route | After | Reason |
|---|---|---|
| `/about`, `/details`, `/help/fabric-care`, `/help/size-guide` | **static** | no data |
| `/policies/accessibility`, `cookies`, `privacy`, `returns`, `shipping`, `terms` | **static** | no data (constants only) |
| `/auth/forgot`, `/auth/reset` | **static** | client forms posting server actions |
| `/_not-found` | static, but OpenNext forces `no-store` on 404 responses (`util.js:209-215`) | |
| `/icon.png`, `/_global-error` | static | |
| `/` | dynamic: **must add `force-dynamic`** | reads products and stock with no request API, so it would otherwise prerender |
| `/collections/all`, `/collections/[slug]`, `/search` | dynamic (`searchParams`) | stock and prices. Add `force-dynamic` explicitly anyway, so nothing hangs on a `searchParams` read |
| `/products/[slug]` | dynamic (params, `searchParams`) | stock. Add `force-dynamic`: a `[slug]` page with no request API would otherwise be cached on first visit |
| `/cart`, `/checkout/success`, `/orders/[token]` | dynamic | cookies, per order. Add `force-dynamic` |
| `/account/**`, `/admin/**` | dynamic (`requireUser`/`requireAdmin` read cookies) | session. Add `force-dynamic` to `admin/layout.tsx` and the account pages |
| `/contact` | dynamic | per-visit form token, `searchParams` |
| `/auth/login`, `/auth/error` | dynamic | `searchParams` (redirect for Google, error reason) |
| all route handlers (`/auth/*`, `/checkout/cancel`, `/api/webhooks/stripe`, `/email-images/*`, `/health`, `/pulse`) | dynamic | unchanged |
| `/robots.txt`, `/sitemap.xml` | dynamic | already `force-dynamic` |

**Expected saving, plainly:**

- Visits and link prefetches to those 13 pages are served by CloudFront from the second request
  per edge onwards. No Lambda runs, no proxy, and nothing wakes.
  - The footer links to 8 of them on every page and `<Link>` prefetches in view, so prefetch
    traffic is probably the larger share **[inferred]**: I did not measure prefetch volume.
- Not saved:
  - any request to a store page (home, collections, products, search, cart), which is where the
    traffic and the database wake-ups are;
  - CloudFront request charges (paid hit or miss);
  - Neon (content pages never touched it).
- In money: about $0.20 per million Lambda requests plus about $0.10 per million for 6 ms at 1 GB.
  Effectively nothing at this size. In speed: content pages go from "Lambda round trip, 2 to 3 s
  if cold" to "edge cache", every time after the first.

---

## 7. Implementation plan

Branch: `git fetch origin && git checkout -B feature/static-content-pages origin/development`.
Run the checks locally before pushing once (CI minutes). Tests come first in each step.

1. **Static route list and build-output check (G2).**
   - Files: `src/lib/static-routes.ts` (the 13-entry `STATIC_ROUTES` list, plus `/_global-error`
     and `/icon.png`), `scripts/check-static-output.mjs`, `package.json` script
     `check:static-output`, `.github/workflows/ci.yml` (run it after `npm run build` in both jobs).
   - Test first: a unit test for the script's pure function (manifest JSON in, problems out).
   - At this step the list is **empty**, because everything is still dynamic, so CI stays green.
2. **Explicit `force-dynamic` on every data page.**
   - Files: `src/app/page.tsx`, `collections/all/page.tsx`, `collections/[slug]/page.tsx`,
     `products/[slug]/page.tsx`, `search/page.tsx`, `cart/page.tsx`, `checkout/success/page.tsx`,
     `orders/[token]/page.tsx`, `account/page.tsx`, `account/orders/[id]/page.tsx`,
     `contact/page.tsx`, `auth/login/page.tsx`, `auth/error/page.tsx`, `admin/layout.tsx`.
   - Test first: a unit test that walks `src/app` and asserts every `page.tsx` or `layout.tsx` not
     covered by `STATIC_ROUTES` exports `dynamic = "force-dynamic"`, directly or through an
     ancestor layout. No behaviour change yet.
3. **Marker cookies.**
   - Files: `src/lib/auth/cookies.ts`, `src/lib/auth/constants.ts`, `src/lib/cart/store.ts`,
     `src/lib/cart/cookie.ts` (the name), `src/lib/policies/cookies.ts`.
   - Tests first (unit, mocking `next/headers` as the existing tests do):
     - `writeSessionCookies` with a refresh token sets `mm_signed_in` with `httpOnly: false`;
     - `clearSessionCookies` deletes it;
     - `writeCart` sets `mm_cart_n` to `cartItemCount`;
     - `writeCart([])` deletes it;
     - the policy test lists both cookies.
4. **Proxy guard (G1) and cookie-writer guard (G4).**
   - Files: `src/proxy.test.ts`, a new `src/lib/cookie-writers.test.ts`, and a comment in
     `src/proxy.ts`.
   - These pass on today's code; they are tripwires for later.
5. **Client visitor hint and header island.**
   - Files: new `src/lib/visitor-hint.ts` and `src/components/header-visitor-links.tsx`;
     `site-header.tsx` (no cookie reads), `mobile-menu.tsx`, `welcome-popup.tsx`, `layout.tsx`
     (render `WelcomePopup` directly, pass `devSignedIn`), `src/app/auth/logout/route.ts` (dev
     cookie readable), `cart-add-button.tsx` (notify). Delete `welcome-offer.tsx`.
   - Tests first:
     - unit tests for `readVisitorHint` (parsing, bad values, missing cookies, a count over 99);
     - the existing e2e `cart.spec.ts` and `welcome-popup.spec.ts` must pass unchanged in both
       `next dev` (override on and off) and `E2E_SERVER=start`;
     - a new e2e test: signed-in marker set via `context.addCookies`, open `/about`, and the account
       link points to `/account` while the popup never appears in 5.5 s;
     - a new e2e test: add to cart on a product page, then go to `/about` (static), and the badge
       shows "1 item".
6. **Turn it on: remove `export const dynamic = "force-dynamic"` from `src/app/layout.tsx`.**
   - Fill `STATIC_ROUTES` with the 15 entries and update the comments in `layout.tsx:16-18,43`,
     `src/lib/site.ts:8-9` and `src/lib/holiday-shipping.ts:4-5`.
   - Test first: the e2e test `e2e/static-pages.spec.ts` (G3).
   - The build's route table must match section 6 exactly. G2 enforces it.
7. **Full checks:**
   - `npm run lint`, `npm run typecheck`;
   - `npm test` with `DATABASE_URL` and `S3_ENDPOINT`;
   - `npm run build` with **and without** `.env.local`, then `npm run check:static-output` on both
     outputs. They must produce the same static list, which proves no page depends on secrets at
     build;
   - `npm run test:e2e` under `next dev` and `E2E_SERVER=start`;
   - `npm run test:e2e` with `DEV_AUTH_USER=` (empty) for the signed-out popup specs.
8. **Docs:** `docs/STATUS.md` (decision and how it works), plus the vault through its skills.

**Rollback:** put the one line `export const dynamic = "force-dynamic";` back in
`src/app/layout.tsx` and empty `STATIC_ROUTES` (one small commit), then deploy. The deploy's `/*`
invalidation clears the cached pages. The browser-side header keeps working under dynamic
rendering, so nothing else needs reverting. To make it a true one-liner, let the G2 script expect an
empty list whenever the root layout exports `force-dynamic`.

### Verifying on staging after deploy

Run these from the owner's terminal. The staging password goes in an environment variable he sets
himself, never in chat or in a file.

```sh
B=https://staging.wearmonmon.com
A="monmon:$STAGING_PASSWORD"

# 1. A static page, twice: the first is a miss (or RefreshHit), the second a hit.
curl -s -o /dev/null -D - -u "$A" $B/about | grep -iE '^(HTTP|x-cache|age|cache-control|set-cookie|etag|content-security-policy|x-frame-options|strict-transport)'
curl -s -o /dev/null -D - -u "$A" $B/about | grep -iE '^(HTTP|x-cache|age|cache-control|set-cookie|etag)'
```

What to expect:

- First request: `x-cache: Miss from cloudfront` (or `RefreshHit`).
- Second request: `x-cache: Hit from cloudfront` and an `age:` header.
- `cache-control: s-maxage=31536000...`, **no `set-cookie` line**, and the CSP, `x-frame-options`
  and HSTS present.

```sh
# 2. Same page with fake session and cart cookies: still a hit, same etag, no set-cookie.
curl -s -o /dev/null -D - -u "$A" -H 'Cookie: mm_id=x; mm_refresh=y; mm_cart=z' $B/about | grep -iE '^(x-cache|etag|set-cookie)'

# 3. A store page is never cached: always a miss, private/no-store.
for i in 1 2; do curl -s -o /dev/null -D - -u "$A" $B/ | grep -iE '^(x-cache|cache-control)'; done

# 4. The password still applies to a cached page: expect 401, not 200.
curl -s -o /dev/null -w '%{http_code}\n' $B/about

# 5. noindex is baked for staging.
curl -s -u "$A" $B/about | grep -o '<meta name="robots"[^>]*>'
```

Also:

- Repeat step 1 for `/policies/privacy`, `/help/size-guide` and `/auth/forgot`.
- Calling the Lambda function URL directly still gives 403.
- After the next deploy, step 1's first request is a miss again (invalidation worked).
- In a browser: sign in on staging, open `/about`. The account icon links to `/account` and no popup
  appears. Add to cart, then open `/policies/terms`: the badge shows the count. Sign out, and the
  badge and account link reset.

---

## 8. Risks not closed, and doubts

1. **The gain is small.** About 13 pages that already cost about 6 ms and no database work. The
   saving is latency on cold or edge-near requests and prefetches, not money. With `warm: 1`, even
   the latency gain mostly shows up only at traffic bursts. If time is short before launch, skipping
   this is defensible.
2. **`Set-Cookie` caching by CloudFront is [unverified].** I could not confirm from disk how
   CloudFront treats `Set-Cookie` on a cacheable response when cookies are forwarded but not part of
   the key. The design assumes the worst. Guards G1 to G4 make it impossible for our code to send
   one on a cacheable response. They do not protect against a future dependency, such as an
   analytics or AB-testing middleware library, that sets cookies; G1 and G4 would catch most such
   additions, since they must live in the proxy.
3. **Pages silently becoming static.** Removing the layout's `force-dynamic` makes `/` prerender
   (seen in the experiment). In SST's build, which has the real `DATABASE_URL`, that would bake stock
   into a page cached for a year. The explicit per-page `force-dynamic` plus G2's exact-match list
   is the defence. G2 **must** run in CI, or this risk is open.
4. **Sessions without a marker** see "Sign in" and the welcome popup until they sign in again.
   Harmless only if shipped before launch, as recommended. On staging, the team signs out and in once.
5. **Cart actions on the optimistic cart page** need to call `notifyVisitorChanged()`. That depends
   on the other team. Without it the badge still updates through the router refresh **[inferred]**:
   `getSnapshot` re-reads on render, but I did not test it with `useOptimistic`.
6. **`cookieStore` change events** are not available in every browser **[unverified]** which ones.
   The design does not rely on them; they are a bonus.
7. **The exact `Cache-Control` OpenNext 3.9.14 sends on staging** is **[inferred]** from its source
   (`util.js:207-242,306-339`) and Next's local output (`s-maxage=31536000`). Check it with curl
   step 1.
8. **I did not deploy anything and did not exercise CloudFront.** Everything about hits, misses,
   invalidation timing and the password check on cached responses comes from reading SST's and
   OpenNext's source, plus how CloudFront Functions are known to behave. Only staging can prove it.
9. **Query strings split the cache** (`utm_*`, `fbclid`). Each variant is one extra Lambda call that
   serves from S3, with no render. Acceptable. A custom cache policy could strip them later; not
   proposed now.
10. **The prerendered HTML is per build.** Two deploys in quick succession, with `wait: false` on
    the invalidation, can briefly serve the previous build's page. Its scripts still exist, because
    `purge` is false. No correctness issue found.
11. **Admin `revalidatePath("/", "layout")`** will regenerate static pages in the background on
    their next miss, but cannot refresh CloudFront (OpenNext's CDN invalidation is a no-op). That is
    harmless, since static pages show no catalog data. Keep it that way: **never put catalog data on
    a static page** without also adding CDN invalidation.

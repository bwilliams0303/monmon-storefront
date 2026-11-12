# Load testing

How to check that the staging site holds up when many people visit at once.

## What load testing is

A load test sends fake shoppers to the site. Each fake shopper (a "virtual user") opens pages, waits a few seconds, and opens more pages, like a real person browsing. We watch how fast the site answers and whether it errors.

We use a free tool called **k6**. It runs on your laptop. The scripts are in `load-tests/`.

## Rules

- **Never test production** (`wearmonmon.com`). The script refuses to run against it. It only accepts `staging.wearmonmon.com` and `localhost`.
- **Staging runs need the owner's go-ahead.** The `launch` and `viral` runs ask you to type `yes`.
- **Do not share the staging password.** It lives only in `.env.loadtest`, which git ignores. Type it into that file yourself. Never paste it into chat.
- **Cost: $0.** Lambda's free allowance is 1 million requests a month and CloudFront's is 10 million. A full `viral` run is roughly 150,000 to 250,000 requests.

## The three profiles

| Profile | What it does | Length | Use it to |
|---|---|---|---|
| `smoke` | 3 shoppers for 1 minute | 1 minute | Prove the script works. Run it first, always. |
| `launch` | Ramp up to 100 shoppers over 2 min, hold 10 min, spike to 300 for 2 min, back to 100 for 2 min, ramp down | about 18 minutes | Check a normal busy launch day. This one has pass or fail rules. |
| `viral` | Steps of 100, 250, 500, 750 and 1,000 shoppers, about 2 minutes each, with 1 minute ramps between, then ramp down | about 17 minutes | Find the ceiling: how many shoppers before it struggles. |

The `viral` run stops itself early if more than 25% of requests fail (checked after the first 30 seconds of trouble). That way a site that has fallen over is not hammered for no reason.

## What a shopper does

Over and over: home page, a collection page, one to three product pages, the cart page, and sometimes a policy page. Between pages it waits 2 to 5 seconds.

On its **first page only**, it also downloads that page's CSS, JavaScript and product images, like a browser on a first visit.

The script finds the page addresses itself when it starts (from the home page and `/sitemap.xml`). If it finds no collection or no product pages, it stops with a clear message.

### Product images

Product images are plain `<img>` tags that point straight at the images CDN (`IMAGES_CDN_URL`, a separate CloudFront address in front of S3). They do **not** go through the website's Lambda. They test the CDN only. The staging password is never sent to the CDN.

### Add to cart is not tested

The "Add to cart" button is not a form. It is a button that calls a server action from JavaScript (`src/components/cart-add-button.tsx`). The page HTML holds no action id for it, and the real id is buried in the JavaScript bundle and changes with every build. Calling it from a script would be fragile, so it is left out. We checked the real page HTML: the only `$ACTION` fields on a product page belong to the newsletter signup form, which must not be tested.

The cart page is still visited, as an empty cart. Adding to the cart writes nothing to the database anyway (the cart is a cookie), so this leaves out very little database work.

## What is NOT covered

Some flows use companies that do not allow load tests, and they would also be blocked by our own rate limits (all test traffic comes from one IP). The test never touches them:

- Stripe's payment page and starting a checkout
- Discount codes
- Sign-in, password reset (Cognito, Google)
- The contact form and the newsletter signup (emails through SES and Klaviyo)
- Shipping labels (Shippo)
- Reviews, `/admin`, the Stripe webhook and `/pulse`

So a pass here means "browsing the store is fast and stable". It does not prove checkout can take a crowd. Stripe's hosted payment page handles that load itself.

## One-time setup

1. Install k6:
   ```
   brew install k6
   ```
2. In the repo root, create a file named `.env.loadtest` with one line:
   ```
   STAGING_PASSWORD=the-staging-password
   ```
   Type the password yourself (it is the `StagingPassword` SST secret). Git ignores this file.

## How to run

Run these from the repo root.

### 1. Try it on your own computer first (smoke, local)

Use a production build, not `npm run dev`. Use port 3100 (3000 is your normal dev site).

```
npm run build
npx next start -p 3100
```

In a second terminal:

```
npm run load:smoke
```

Local runs need the local database running (`npm run db:up`) and sample products (`npm run db:seed`).

### 2. Smoke test staging

```
npm run load:smoke -- staging
```

It should finish with no failed requests. If it says the login was refused, the password in `.env.loadtest` is wrong or out of date.

### 3. The launch test (staging)

```
npm run load:launch -- staging
```

Read what it prints, then type `yes`. Do not close the terminal for about 18 minutes.

### 4. The viral test (staging)

```
npm run load:viral -- staging
```

Same steps. It takes about 17 minutes. Open the AWS pages below in another window while it runs.

After each run, results are saved in `load-test-results/` as a `.txt` (short) and a `.json` (full). They hold no secrets. Git ignores the folder.

## How to read the results

The terminal prints a short summary at the end. The most important lines:

- **Failed requests.** Should be under 1%.
- **p95 page time.** "p95" means: 95 out of every 100 page loads were faster than this number. It shows what a slow-ish visit feels like and ignores rare freak delays. Median is the typical visit.
- **Problems (counts).** 5xx = the server broke. 429/503 = the server or AWS said "too busy". 401/403 = login refused (wrong password). Timeouts = no answer in 30 seconds.
- **Page time by type.** Which pages are slowest.

**A `launch` pass** means: failed requests under 1% **and** p95 page time under 1,500 ms (1.5 seconds). The summary ends with "Thresholds: all passed." The `smoke` run only checks failures.

**For `viral`** there is no pass or fail. Find the step (number of shoppers) where p95 passes 1,500 ms or errors begin. That step is the ceiling. Write it in the Results table.

Pages here are rendered fresh for every visit (nothing is cached), so each page view costs one Lambda run plus database reads. Expect slow first requests after a quiet period (a "cold start").

## What to look at in AWS afterwards

Use the AWS console in region **us-west-2**, and set the time range to cover the test.

- **Lambda** (the web server function): *Concurrent executions* (how many copies ran at once), *Throttles* (should be 0), *Duration* (p95 and max), *Errors*.
- **CloudFront** (the staging distribution): *5xx error rate* and *Total error rate*.
- **Neon** (console.neon.tech, the `staging` branch): *Connections* and *Compute* (CPU and whether it scaled up). Each Lambda copy keeps its own database connections, so many copies can run into Neon's connection limit.

If Lambda throttles or Neon connections are the limit, say so in the Results table notes. Those are the likely bottlenecks.

## Results

Fill this in after each real run.

| Date | Profile | Target | Peak users | Requests | Failed % | p95 page time | Ceiling or pass? | 5xx / throttles / timeouts | AWS notes (Lambda, CloudFront, Neon) |
|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | |
| | | | | | | | | | |
| | | | | | | | | | |

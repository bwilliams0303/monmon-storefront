# Runtime secrets from SSM Parameter Store: design

Date: 2026-11-17. Status: waiting for the owner's approval.

## Why

Today every secret is copied into the Lambda functions' environment variables at deploy. Anyone (or
any tool) that can read a function's configuration in AWS can read the Stripe key, the database URL
and the rest in plain text. The owner called this unacceptable (2026-11-17). From here on, deployed
servers fetch their secrets from a secrets store when they start, and the function configuration
holds no secret values.

## Decisions the owner made (2026-11-17)

- **Store: AWS SSM Parameter Store**, encrypted (`SecureString`) parameters. Secrets Manager was
  considered and dropped because it costs $0.40 per secret per month; Parameter Store is free here.
- **Loading: once at startup** (approach A below).

## Goals

- No secret value in any Lambda function's environment variables, on staging and production.
- Each function can read only the parameters it needs.
- $0 added monthly cost.
- Local development, CI and e2e work exactly as today, with no AWS calls.
- The owner keeps one way of entering a secret.

## Non-goals

- Automatic rotation.
- The three values that cannot be fetched at run time and stay as they are:
  - `GoogleClientId` / `GoogleClientSecret`: Cognito stores them in its identity-provider settings.
  - The origin-lock value and `StagingPassword` inside the CloudFront Function's code.
  - `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN`: the DSN ships to browsers and is built in.
- GitHub Actions secrets (`STAGING_DATABASE_URL`, `PRODUCTION_DATABASE_URL`, `SENTRY_AUTH_TOKEN`).
- Deploying anything. The owner deploys staging, and production gets this with the launch merge of
  `development` into `main`.

## Anti-goals

- A secret value in a log line, an error message, a Sentry event or a test snapshot.
- A deployed server that starts without its secrets and runs "unlocked" or half-working. Missing
  secrets must fail loudly.
- Any AWS call during `next build`, in CI, in e2e or under `next dev`.

## Approaches considered

- **A. Load once at startup (chosen).** Each function reads its parameters in one call on cold start
  and puts them in the process's memory (`process.env`). The rest of the code is unchanged. Small
  change, low risk to checkout and webhook code.
- **B. Fetch on use.** `env()` becomes async and its 17 callers plus the proxy change. The values
  never enter `process.env`. Much larger change to working money code for a small gain.
- **C. AWS Parameters and Secrets Lambda extension.** Needs B's code changes, adds a layer to every
  function and slows cold starts further. Dropped.

## What counts as a secret here

| Variable | Web | Job (`ExpireHolds`) | Sign-in triggers |
|---|---|---|---|
| `DATABASE_URL` | yes | yes | |
| `STRIPE_SECRET_KEY` | yes | yes | |
| `STRIPE_WEBHOOK_SECRET` | yes | | |
| `SHIPPO_API_TOKEN` | yes | | |
| `KLAVIYO_PRIVATE_KEY` | yes | yes | |
| `PASSWORD_RESET_SECRET` | yes | | |
| `ORIGIN_VERIFY_SECRET` | yes | | |
| `ADMIN_EMAILS` | yes | | yes |

Everything else in the `environment` blocks (stage, bucket names, Cognito ids, list id, site URL,
Sentry DSN and release) is not secret and stays an environment variable.

## Design

### Where the values live (builder's proposal, not an owner decision)

- One `SecureString` parameter per secret, named `/monmonweb/<stage>/<VARIABLE_NAME>`, standard
  tier, encrypted with the AWS-managed `aws/ssm` key (free).
- **The deploy writes them.** `infra/` creates each parameter from the existing `sst.Secret` value.
  The owner keeps typing secrets with `npx sst secret set <Name> <value> --stage <stage>` and
  deploying, exactly as today.
  - Why not have him type values straight into Parameter Store: `PasswordResetSecret` must stay an
    SST secret anyway (the deploy derives the CloudFront origin-lock value from it), so two ways of
    entering secrets would exist. It also removes any migration step: the same deploy that removes
    the environment variables creates the parameters, with the functions depending on them.
  - Trade-off: the values also remain in SST's encrypted deploy state, as they do today.
  - `ORIGIN_VERIFY_SECRET` is the derived HMAC from `infra/edge.ts`, stored as its own parameter.

### Permissions

- Each function gets `ssm:GetParameters` on exactly the parameter ARNs in its column above, nothing
  wider (no `/monmonweb/<stage>/*`).
- Whether `kms:Decrypt` on the `aws/ssm` key must be granted explicitly is to be confirmed on
  staging; if needed, grant it limited with `kms:ViaService = ssm.us-west-2.amazonaws.com`.

### The loader

- New module `src/lib/secrets/load.ts`. It must not import `server-only` (the job and the triggers
  use it) and uses `.ts` import extensions where plain-Node scripts could reach it.
- `loadSecrets()`:
  - reads `SECRETS_PATH` (e.g. `/monmonweb/staging`) and `SECRET_NAMES` (comma-separated variable
    names), both plain environment variables set by `infra/`;
  - when `SECRETS_PATH` is unset, returns at once and calls nothing (local, CI, e2e, build);
  - otherwise makes one `GetParameters` call with decryption (at most 10 names per call; the web
    function has 8) and sets `process.env[NAME]` for each;
  - throws if any requested name is missing or the call fails, naming the variables but never a value;
  - caches its promise, so concurrent and later calls do no work; a failed load is not cached, so
    the next request retries;
  - short timeout (about 3 s) and the SDK's default retries.
- New dependency: `@aws-sdk/client-ssm` (same family and version range as the SDK clients already used).

### Who calls it

- **Web:** `register()` in `src/instrumentation.ts` awaits `loadSecrets()` before starting Sentry.
  Next's docs say `register` completes before the server handles requests. Because that is unproven
  under SST/OpenNext on Lambda, `proxy()` in `src/proxy.ts` also awaits `loadSecrets()` first (a
  cached no-op once loaded). The origin lock therefore never sees a missing secret on a deployed stage.
- **Job:** `handler` in `src/jobs/expire-holds.ts` awaits it before parsing its environment.
- **Sign-in triggers:** both handlers await it before reading `ADMIN_EMAILS`.
- `src/lib/env.ts` and its stage/key rules do not change: they validate `process.env` after the load.

### `infra/` changes

- New `infra/parameters.ts`: creates the parameters and exports, per function, the environment
  (`SECRETS_PATH`, `SECRET_NAMES`) and the permission statement.
- `infra/web.ts`, `infra/cron.ts`, `infra/auth.ts`: remove the secret variables from `environment`,
  add the two plain variables and the permission.
- The site build no longer receives secrets. CI already builds with none, so this is the tested path.

### Tests

- Loader unit tests with a fake SSM client: no-op without `SECRETS_PATH`; sets the variables;
  missing name throws without leaking values; single call under concurrency; retry after failure.
- An infra source test (same style as `infra/web-warm.test.ts`): no `environment` block in `infra/`
  references a secret's `.value` except the allowed Sentry DSN, and each function's `SECRET_NAMES`
  matches the table above.
- Existing suites (unit, e2e, build with and without `.env.local`, `typecheck:infra`) stay green.

### Proving it on staging (owner deploys; steps go in `docs/DEPLOYMENT.md`)

1. After the deploy, list each function's environment variable **names** and confirm none of the
   eight is present.
2. Load the site through `https://staging.wearmonmon.com`, sign in, run a sandbox checkout and
   confirm the order appears (webhook), buy a test label, and wait for one scheduled job run.
3. Hit the Lambda URL directly and confirm it still answers 403 (origin lock).
4. Compare cold-start time before and after (expected cost: one SSM call, roughly 50 to 150 ms,
   not yet measured).

Note: a staging deploy turns the hand-paused scheduled job back on.

### Docs to update in the same PR

`docs/DEPLOYMENT.md` (how secrets flow, the staging proof), `docs/STATUS.md`, `docs/MONITORING.md`
where it describes secrets reaching the build, and `CLAUDE.md` if any line becomes wrong. The vault's
"AWS Services" and "System Overview" pages are updated afterwards through the `claude-obsidian` skills.

## Left to the builder

- The exact Pulumi/SST resource code for the parameters and dependency ordering. The parameters and
  each function's read permission must exist before the new function code runs, or the first cold
  start after the deploy fails with `AccessDenied`.
- Parameter Store refuses an empty value. All eight secrets are required today; the infra test
  should assert none of them has an empty default.
- The loader follows `src/jobs/expire-holds.ts`'s style: relative imports with `.ts` extensions,
  nothing from `@/`.
- Loader internals (client reuse, timeout mechanism), within the rules above.
- Test file layout.

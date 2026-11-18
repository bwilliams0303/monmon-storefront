# Runtime Secrets from SSM Parameter Store Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deployed Lambda functions load their eight secrets from encrypted SSM parameters at cold start, and no function's environment variables hold a secret value.

**Architecture:** The deploy writes one `SecureString` parameter per secret from the existing `sst.Secret` values. A small loader reads a function's parameters in one `GetParameters` call and copies them into `process.env`; the site, the scheduled job and the two sign-in triggers await it before reading any secret. Without `SECRETS_PATH` (local, CI, e2e, build) the loader does nothing.

**Tech Stack:** Next.js 16 (read `node_modules/next/dist/docs/` before Next code), SST v4 / Pulumi (`infra/`), `@aws-sdk/client-ssm`, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-17-runtime-secrets-design.md`

## Global Constraints

- Branch `feature/ssm-secrets` from `origin/development`. PR into `development` only. Never push to `staging` or `main`.
- No `sst deploy`, `sst dev`, `sst secret`, `sst diff` or any AWS call. No `pkill`. Never print `.env.local`.
- Node 24 first on PATH: `export PATH=$HOME/.nvm/versions/node/v24.18.0/bin:$PATH`.
- A secret value never appears in a log line, error message, Sentry event or test snapshot. Errors name variables only.
- No AWS call when `SECRETS_PATH` is unset.
- Parameter name: `/monmonweb/<stage>/<VARIABLE_NAME>`, `SecureString`, standard tier, default `aws/ssm` key.
- Secrets per function (exact):
  - web: `DATABASE_URL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SHIPPO_API_TOKEN`, `KLAVIYO_PRIVATE_KEY`, `PASSWORD_RESET_SECRET`, `ORIGIN_VERIFY_SECRET`, `ADMIN_EMAILS`
  - job: `DATABASE_URL`, `STRIPE_SECRET_KEY`, `KLAVIYO_PRIVATE_KEY`
  - sign-in triggers: `ADMIN_EMAILS`
- `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` and every non-secret variable stay plain environment variables.
- `src/lib/env.ts` does not change.
- Files reachable from the job or the triggers: no `server-only`, no `@/` imports, relative imports with `.ts` extensions.
- Commits: imperative, one concern each, ending with the `Co-Authored-By` trailer.

## Review Focus

1. The SSM call fails once on a cold start (throttle, network): the next request must retry, not reuse the failure. (Task 1 test "retries after a failed load".)
2. An old secret environment variable is still present during rollout: the stored value wins. (Task 1 test "overwrites a value already in the environment".)
3. A parameter is missing in the store: the error lists the variable names and no values, and nothing is half-set. (Task 1 test "names missing variables and sets nothing".)
4. `SECRETS_PATH` is set but `SECRET_NAMES` is blank (a broken deploy): throw rather than start with no secrets. (Task 1 test "refuses a path with no names".)
5. Secrets fail to load on a deployed stage: no request passes the origin lock or reaches a page. (Task 2 test "proxy rejects when secrets cannot load".)

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/secrets/load.ts` (new) | `loadSecrets()`: read parameters, set `process.env`, cache |
| `src/lib/secrets/load.test.ts` (new) | Loader tests with a fake fetcher |
| `src/instrumentation.ts`, `src/proxy.ts`, `src/jobs/expire-holds.ts`, `src/auth-triggers/pre-sign-up.ts`, `src/auth-triggers/post-confirmation.ts` | Await the loader before any secret read |
| `infra/secret-names.ts` (new, no SST globals) | The per-function lists above, importable by tests |
| `infra/parameters.ts` (new) | Creates the parameters; `secretAccess()` gives each function its environment and permission |
| `infra/parameters.test.ts` (new) | Source tests: no secret in any `environment` block; lists match |
| `infra/web.ts`, `infra/cron.ts`, `infra/auth.ts` | Drop secret variables, add `secretAccess()` |
| `docs/DEPLOYMENT.md`, `docs/STATUS.md`, `docs/MONITORING.md`, `CLAUDE.md` | How secrets flow now; staging proof steps |

Tasks 1 and 2 (one agent) and Task 3 (another agent) touch disjoint files and can run in parallel, each in its own worktree and branch (`feature/ssm-secrets-app`, `feature/ssm-secrets-infra`), merged into `feature/ssm-secrets` by the product manager. Task 4 follows.

---

### Task 1: The loader

**Files:**
- Create: `src/lib/secrets/load.ts`, `src/lib/secrets/load.test.ts`
- Modify: `package.json` / lockfile (`npm install @aws-sdk/client-ssm@^3.1152.0`)

**Interfaces:**
- Produces:
  ```ts
  /** Full parameter names in, { fullName: value } out. Names the store does not have are simply absent. */
  export type FetchParameters = (names: string[]) => Promise<Record<string, string>>;
  export function loadSecrets(deps?: { env?: NodeJS.ProcessEnv; fetchParameters?: FetchParameters }): Promise<void>;
  /** Test helper. */
  export function resetSecretsCache(): void;
  ```

- [ ] **Step 1: Write the failing tests** in `load.test.ts`. Each passes its own `env` object and a `vi.fn()` fetcher, and calls `resetSecretsCache()` in `beforeEach`.

  | Test name | Setup | Assertions |
  |---|---|---|
  | does nothing without SECRETS_PATH | `env = {}` | resolves; fetcher not called |
  | sets each variable from its parameter | `env = { SECRETS_PATH: "/monmonweb/staging", SECRET_NAMES: "DATABASE_URL,STRIPE_SECRET_KEY" }`; fetcher returns both | fetcher called once with `["/monmonweb/staging/DATABASE_URL", "/monmonweb/staging/STRIPE_SECRET_KEY"]`; `env.DATABASE_URL` and `env.STRIPE_SECRET_KEY` equal the returned values |
  | overwrites a value already in the environment | as above plus `env.DATABASE_URL = "old"` | `env.DATABASE_URL` is the stored value |
  | names missing variables and sets nothing | fetcher returns only `DATABASE_URL` (value `"postgres://sentinel-value"`) | rejects; message contains `STRIPE_SECRET_KEY`; message does not contain `sentinel-value`; `env.DATABASE_URL` is undefined |
  | refuses a path with no names | `SECRET_NAMES: " "` | rejects with a message containing `SECRET_NAMES`; fetcher not called |
  | reports a failed call without its message | fetcher rejects with `Object.assign(new Error("boom sentinel-value"), { name: "ThrottlingException" })` | rejects; message contains `ThrottlingException`, not `sentinel-value` |
  | loads once under concurrency | two `loadSecrets()` calls awaited together, then a third | fetcher called once |
  | retries after a failed load | fetcher rejects once, then resolves | first call rejects; second resolves; fetcher called twice |
  | asks for at most 10 names per call | 12 names | fetcher called twice, with 10 then 2 names |

- [ ] **Step 2: Run** `npx vitest run src/lib/secrets` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement `load.ts`.**
  - Error text: `Could not load secrets from Parameter Store: missing <NAMES, comma-separated>` and `Could not load secrets from Parameter Store: <error.name>`.
  - Validate everything before setting anything.
  - The default fetcher imports `@aws-sdk/client-ssm` dynamically (so local and build never load it), sends `GetParametersCommand` with `WithDecryption: true`, uses a 3-second request timeout and the SDK's default retries, and reuses one client.
  - The cache is the in-flight/settled promise; clear it when it rejects.

- [ ] **Step 4: Run** `npx vitest run src/lib/secrets` — Expected: PASS (9 tests).

- [ ] **Step 5: Commit** — `Add a loader that reads secrets from Parameter Store`.

### Task 2: Call the loader before any secret is read

**Files:**
- Modify: `src/instrumentation.ts`, `src/proxy.ts`, `src/jobs/expire-holds.ts`, `src/auth-triggers/pre-sign-up.ts`, `src/auth-triggers/post-confirmation.ts`
- Test: `src/instrumentation.test.ts`, the existing proxy test file, `src/jobs/expire-holds.test.ts`

**Interfaces:**
- Consumes: `loadSecrets(): Promise<void>` from Task 1.
- Produces: `proxy(request)` becomes `async` (returns `Promise<NextResponse>`); both trigger handlers become `async`.

- [ ] **Step 1: Write the failing tests** (mock `loadSecrets` with `vi.mock`).
  - instrumentation: "loads secrets before starting Sentry" (in the `nodejs` runtime `loadSecrets` is called); "keeps starting when secrets cannot load" (`loadSecrets` rejects: `register()` still resolves and the failure is passed to `reportError` once); "does not load secrets outside the Node.js runtime".
  - proxy: "waits for secrets before the origin lock" (the mock sets `process.env.ORIGIN_VERIFY_SECRET` when awaited; a request carrying the matching header on `APP_STAGE=staging` passes); "proxy rejects when secrets cannot load" (`await expect(proxy(request)).rejects.toThrow()`). Update existing proxy tests to `await`.
  - job: "loads secrets before reading its environment" (the mock sets `DATABASE_URL` etc.; assert `loadSecrets` was called before `jobEnv` parsing by having the mock reject and expecting the handler to reject with that error).

- [ ] **Step 2: Run** `npx vitest run src/instrumentation.test.ts src/proxy src/jobs/expire-holds.test.ts` — Expected: the new tests FAIL.

- [ ] **Step 3: Implement.**
  - `register()`: inside the `nodejs` branch, `try { await loadSecrets() } catch (error) { ... }` then import the Sentry config; after Sentry is started, report a caught error with `reportError(error, { label: "Secrets failed to load at startup" })`. It must not throw: the proxy enforces the load per request, which also gives a retry.
  - `proxy()`: `await loadSecrets()` as its first statement, before `originLock`.
  - `runHandler()` in `expire-holds.ts`: `await loadSecrets()` as its first statement (the existing `catch` in `handler` then reports a failure as a crash). Relative import with `.ts`.
  - Both trigger handlers: `async`, `await loadSecrets()` first, then the existing call unchanged.

- [ ] **Step 4: Run** `npm test` with `DATABASE_URL=postgres://postgres:postgres@localhost:5432/monmon S3_ENDPOINT=http://localhost:9090`, then `npm run lint` and `npm run typecheck` — Expected: all pass.

- [ ] **Step 5: Commit** — `Load secrets before the site, the job and the sign-in triggers read them`.

### Task 3: Parameters and permissions in `infra/`

**Files:**
- Create: `infra/secret-names.ts`, `infra/parameters.ts`, `infra/parameters.test.ts`
- Modify: `infra/web.ts` (the `environment` and `permissions` blocks), `infra/cron.ts` (`function`), `infra/auth.ts` (`authTrigger`)

**Interfaces:**
- Produces:
  ```ts
  // infra/secret-names.ts (plain TypeScript, no `sst`/`$app`/`aws` globals)
  export const WEB_SECRETS = [/* the eight, in the Global Constraints order */] as const;
  export const JOB_SECRETS = ["DATABASE_URL", "STRIPE_SECRET_KEY", "KLAVIYO_PRIVATE_KEY"] as const;
  export const AUTH_TRIGGER_SECRETS = ["ADMIN_EMAILS"] as const;
  export type SecretName = (typeof WEB_SECRETS)[number];

  // infra/parameters.ts
  export function secretAccess(names: readonly SecretName[]): {
    environment: { SECRETS_PATH: string; SECRET_NAMES: string };
    permission: { actions: ["ssm:GetParameters"]; resources: $util.Output<string>[] };
  };
  ```

- [ ] **Step 1: Write the failing source tests** in `infra/parameters.test.ts` (read sources with `readFileSync`, the style of `infra/web-warm.test.ts`; import `./secret-names` directly):
  - "no function environment holds a secret": `web.ts`, `cron.ts` and `auth.ts` contain none of `databaseUrl.value`, `stripeSecretKey.value`, `stripeWebhookSecret.value`, `shippoApiToken.value`, `klaviyoPrivateKey.value`, `passwordResetSecret.value`, `adminEmails.value`, and none of `ORIGIN_VERIFY_SECRET: originVerifySecret`.
  - "the Sentry DSN stays a plain variable": `web.ts` still contains `SENTRY_DSN: sentryDsn.value` and `NEXT_PUBLIC_SENTRY_DSN: sentryDsn.value`.
  - "each function asks for exactly its secrets": `web.ts` contains `secretAccess(WEB_SECRETS)`, `cron.ts` `secretAccess(JOB_SECRETS)`, `auth.ts` `secretAccess(AUTH_TRIGGER_SECRETS)`; `WEB_SECRETS`, `JOB_SECRETS`, `AUTH_TRIGGER_SECRETS` equal the Global Constraints lists.
  - "every secret has a parameter": `parameters.ts` maps every name in `WEB_SECRETS` to a value.
  - "permissions are per parameter": `parameters.ts` does not contain `/*` in a resource.
  - "no secret may be blank": in `infra/secrets.ts`, only `SentryDsn` is declared with a default value.

- [ ] **Step 2: Run** `npx vitest run infra/parameters.test.ts` — Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `parameters.ts`: a record from each `SecretName` to its source (`databaseUrl.value` … `adminEmails.value`, and `originVerifySecret` from `./edge` for `ORIGIN_VERIFY_SECRET`); one `aws.ssm.Parameter` each, named `/monmonweb/${$app.stage}/<NAME>`, type `SecureString`. `secretAccess(names)` returns `SECRETS_PATH = /monmonweb/${$app.stage}`, `SECRET_NAMES = names.join(",")` and the ARNs of exactly those parameters.
  - `web.ts`: remove the eight secret lines from `environment`, spread `secretAccess(WEB_SECRETS).environment`, add its `permission` to `permissions`. Keep every comment that still applies; move the origin-lock comment to `parameters.ts`.
  - `cron.ts`: same with `JOB_SECRETS`; add `permissions: [permission]`.
  - `auth.ts`: same with `AUTH_TRIGGER_SECRETS` inside `authTrigger`, using the function's `permissions` option (leave the existing Cognito `RolePolicy` loop alone).
  - Ordering: the permission's resources are the parameters' ARN outputs, so each role policy depends on its parameters. Say in a comment in `parameters.ts` that the first deploy must be watched for an `AccessDenied` cold start (unproven until a staging deploy).

- [ ] **Step 4: Run** `npx vitest run infra`, then `npx sst install && npm run typecheck:infra`, then `npm run lint` — Expected: all pass. (`sst install` only downloads provider types; it deploys nothing.)

- [ ] **Step 5: Commit** — `Keep secrets in Parameter Store instead of Lambda environment variables`.

### Task 4: Docs

**Files:**
- Modify: `docs/DEPLOYMENT.md`, `docs/STATUS.md`, `docs/MONITORING.md`, `CLAUDE.md`, `infra/secrets.ts` (header comment)

- [ ] **Step 1:** `docs/DEPLOYMENT.md`: add a section "How secrets reach the servers" (typed with `sst secret set`, written to `/monmonweb/<stage>/<NAME>` by the deploy, read at cold start; a changed secret still needs a deploy; the three values that stay deploy-time) and a section "Proving runtime secrets on staging" with the spec's four checks, including the exact command that lists a function's environment variable **names only** (`aws lambda get-function-configuration ... --query 'Environment.Variables | keys(@)'`), and the note that a staging deploy turns the paused job back on.
- [ ] **Step 2:** `docs/STATUS.md`: record the change and that it is unproven until a staging deploy. `docs/MONITORING.md`: add the log text `Could not load secrets from Parameter Store` and `Secrets failed to load at startup` to the runbook with what to check (the parameters exist, the role's `ssm:GetParameters` statement). `CLAUDE.md`: add one "Lessons learned" line that new secrets go in `infra/secret-names.ts` and `infra/parameters.ts`, never a function's `environment`. Follow each doc's existing voice; plain language.
- [ ] **Step 3: Run** `npm run lint` — Expected: pass.
- [ ] **Step 4: Commit** — `Document runtime secrets and the staging proof`.

### Final checks (product manager, on `feature/ssm-secrets`)

- [ ] `npm run lint`, `npm run typecheck`, `npm test` (with the DB and S3 variables), `npm run build`, `npm run build` with `.env.local` moved away, `npm run test:e2e`, `npx sst install && npm run typecheck:infra`.
- [ ] `grep -rn "sentinel\|console.log" src/lib/secrets` shows nothing unexpected; read the full diff.
- [ ] Push once, open the PR into `development`, `gh pr merge <n> --auto --merge`, then `npm run clean:worktrees` after it merges.

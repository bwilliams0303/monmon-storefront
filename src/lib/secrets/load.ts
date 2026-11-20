// Loads secrets from AWS SSM Parameter Store into process.env at cold start.
// Also runs inside plain Lambda handlers (the job, the sign-in triggers): no "server-only", no
// "@/" imports. Errors name variables and error types only, never a value.

type Env = Record<string, string | undefined>;

/** Full parameter names in, { fullName: value } out. Names the store does not have are absent. */
export type FetchParameters = (names: string[]) => Promise<Record<string, string>>;

/** GetParameters accepts at most 10 names per call. */
const BATCH = 10;

let pending: Promise<void> | undefined;

/** Test helper. */
export function resetSecretsCache(): void {
  pending = undefined;
}

let client: import("@aws-sdk/client-ssm").SSMClient | undefined;

const defaultFetch: FetchParameters = async (names) => {
  const { SSMClient, GetParametersCommand } = await import("@aws-sdk/client-ssm");
  client ??= new SSMClient({ requestHandler: { requestTimeout: 3000 } });
  const result = await client.send(new GetParametersCommand({ Names: names, WithDecryption: true }));
  const found: Record<string, string> = {};
  for (const p of result.Parameters ?? []) {
    if (p.Name !== undefined && p.Value !== undefined) found[p.Name] = p.Value;
  }
  return found;
};

async function load(env: Env, fetchParameters: FetchParameters): Promise<void> {
  const path = env.SECRETS_PATH;
  if (!path) return;

  const names = (env.SECRET_NAMES ?? "")
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean);
  if (names.length === 0) {
    throw new Error("Could not load secrets from Parameter Store: SECRETS_PATH is set but SECRET_NAMES is empty");
  }

  const fullNames = names.map((n) => `${path}/${n}`);
  const values: Record<string, string> = {};
  try {
    for (let i = 0; i < fullNames.length; i += BATCH) {
      Object.assign(values, await fetchParameters(fullNames.slice(i, i + BATCH)));
    }
  } catch (error) {
    const kind = error instanceof Error ? error.name : "UnknownError";
    throw new Error(`Could not load secrets from Parameter Store: ${kind}`);
  }

  const missing = names.filter((_, i) => values[fullNames[i]] === undefined);
  if (missing.length > 0) {
    throw new Error(`Could not load secrets from Parameter Store: missing ${missing.join(", ")}`);
  }

  names.forEach((name, i) => {
    env[name] = values[fullNames[i]];
  });
}

/**
 * Fills process.env from the parameters named by SECRETS_PATH and SECRET_NAMES. Does nothing (and
 * makes no AWS call) without SECRETS_PATH. Loads once; a failed load is forgotten so the next call
 * retries. A stored value replaces one already in the environment.
 */
export function loadSecrets(
  deps: { env?: Env; fetchParameters?: FetchParameters } = {},
): Promise<void> {
  const { env = process.env, fetchParameters = defaultFetch } = deps;
  if (!env.SECRETS_PATH) return Promise.resolve();
  if (!pending) {
    const attempt = load(env, fetchParameters);
    pending = attempt;
    attempt.catch(() => {
      if (pending === attempt) pending = undefined;
    });
  }
  return pending;
}

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ID_TOKEN_COOKIE } from "@/lib/auth/constants";
import { signIdToken, testVerifier, TEST_ISSUER } from "@/lib/auth/test-jwt";
import { resetEnvCache } from "@/lib/env";

// Behavioural proof that the admin area is locked on the server. admin-guard.test.ts reads the
// source; this one RUNS every admin server action, route handler, page and the layout with the
// REAL requireAdmin() (real token verification, real allow-list and group rules) as various
// visitors who are not admins, and checks that each one stops and that nothing was touched:
// no database, Stripe, Shippo, email, S3, Cognito, outbound fetch or cache purge.
// Entry points are discovered from the filesystem, so a new one is covered automatically.

// ---- Everything a handler could touch is a recorder that fails loudly ----
const touched: string[] = [];
const touch = (what: string) => {
  touched.push(what);
  throw new Error(`${what} must not be touched`);
};

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    has: (name: string) => jar.has(name),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({
  revalidatePath: () => touch("revalidatePath"),
  revalidateTag: () => touch("revalidateTag"),
  unstable_cache: () => touch("unstable_cache"),
}));
vi.mock("@/lib/auth/verifier", () => ({ idTokenVerifier: () => testVerifier() }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/schema")>()),
  getDb: () => touch("database"),
}));
vi.mock("@/lib/stripe", () => ({ getStripe: () => touch("Stripe") }));
vi.mock("@/lib/shipping/shippo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/shipping/shippo")>()),
  getShippo: () => touch("Shippo"),
}));
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  sendEmail: () => touch("email"),
}));
vi.mock("@aws-sdk/client-sesv2", () => ({
  SESv2Client: class {
    send = () => touch("SES");
  },
  SendEmailCommand: class {},
}));
vi.mock("@aws-sdk/client-s3", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aws-sdk/client-s3")>()),
  S3Client: class {
    send = () => touch("S3");
  },
}));
vi.mock("@aws-sdk/client-cognito-identity-provider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aws-sdk/client-cognito-identity-provider")>()),
  CognitoIdentityProviderClient: class {
    send = () => touch("Cognito");
  },
}));
const fetchMock = vi.fn(() => touch("network (fetch)"));

// ---- Discover the entry points ----
const ROOT = join(__dirname, "..", "..", "..");
const SRC = join(ROOT, "src");
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
const rel = (path: string) => relative(ROOT, path).split(sep).join("/");

const files = walk(SRC);
const adminApp = join(SRC, "app", "admin");
const isUseServer = (path: string) => /^\s*(?:\/\/.*\n|\/\*[\s\S]*?\*\/\s*)*["']use server["']/.test(readFileSync(path, "utf8"));
const callsRequireAdmin = (path: string) => readFileSync(path, "utf8").includes("requireAdmin(");

// Server actions the admin UI can call: anything under an admin folder, plus any action module that uses requireAdmin.
const actionFiles = files.filter(
  (path) => isUseServer(path) && (/[\\/]admin[\\/]/.test(path) || callsRequireAdmin(path)),
);
const routeFiles = files.filter((path) => path.startsWith(adminApp) && path.endsWith(`${sep}route.ts`));
const pageFiles = files.filter((path) => path.startsWith(adminApp) && /[\\/]page\.tsx$/.test(path));
const layoutFile = join(adminApp, "layout.tsx");

type AnyFn = (...args: unknown[]) => Promise<unknown>;
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

async function entries() {
  const actions: { label: string; call: () => Promise<unknown> }[] = [];
  for (const path of actionFiles) {
    const mod = (await import(/* @vite-ignore */ path)) as Record<string, unknown>;
    for (const [name, fn] of Object.entries(mod)) {
      if (typeof fn !== "function") continue;
      const form = new FormData();
      for (const key of ["productId", "variantId", "imageId", "collectionId", "discountId", "reviewId", "orderId", "returnId"]) {
        form.set(key, "1");
      }
      // Actions take (state, formData), (formData) or plain ids. The guard must stop all of them.
      actions.push({ label: `action ${rel(path)}: ${name}`, call: () => (fn as AnyFn)({ error: null, message: null, status: "idle" }, form) });
    }
  }
  const routes: { label: string; call: () => Promise<unknown> }[] = [];
  for (const path of routeFiles) {
    const mod = (await import(/* @vite-ignore */ path)) as Record<string, unknown>;
    for (const method of METHODS) {
      const handler = mod[method];
      if (typeof handler !== "function") continue;
      routes.push({
        label: `route ${method} ${rel(path)}`,
        call: () => (handler as AnyFn)(new Request("http://localhost:3000/admin/orders/print/x?ids=1,2", { method }), { params: Promise.resolve({}) }),
      });
    }
  }
  const pages: { label: string; call: () => Promise<unknown> }[] = [];
  for (const path of pageFiles) {
    const mod = (await import(/* @vite-ignore */ path)) as { default: AnyFn };
    pages.push({
      label: `page ${rel(path)}`,
      call: () => mod.default({ params: Promise.resolve({ id: "1" }), searchParams: Promise.resolve({}) }),
    });
  }
  const layout = (await import(/* @vite-ignore */ layoutFile)) as { default: AnyFn };
  pages.push({ label: `layout ${rel(layoutFile)}`, call: () => layout.default({ children: null }) });
  return { actions, routes, pages };
}

// ---- Visitors ----
const GOOGLE = {
  "cognito:username": "Google_1234567890",
  identities: [{ providerName: "Google", providerType: "Google", userId: "1234567890" }],
};
const OWNER = "owner@example.com"; // on ADMIN_EMAILS below

type Visitor = { name: string; token?: string; denial: RegExp; setup?: () => void };
const NOT_FOUND = /^NOT_FOUND$/;
const SIGN_IN = /^REDIRECT \/auth\/login\?returnTo=.*&provider=google$/;

const visitors: Visitor[] = [
  { name: "signed out (no cookies)", denial: SIGN_IN },
  { name: "customer: native sign-in, not on the allow-list", token: signIdToken({ claims: { email: "pat@example.com" } }), denial: NOT_FOUND },
  { name: "customer: signed in with Google, not on the allow-list", token: signIdToken({ claims: { ...GOOGLE, email: "pat@example.com" } }), denial: NOT_FOUND },
  { name: "allow-listed email, native sign-in, no group", token: signIdToken({ claims: { email: OWNER } }), denial: NOT_FOUND },
  { name: "allow-listed email, Google, but not in the admin group", token: signIdToken({ claims: { ...GOOGLE, email: OWNER } }), denial: NOT_FOUND },
  { name: "allow-listed email, Google, in some other group", token: signIdToken({ claims: { ...GOOGLE, email: OWNER, "cognito:groups": ["customers"] } }), denial: NOT_FOUND },
  { name: "admin group, Google, NOT on the allow-list", token: signIdToken({ claims: { ...GOOGLE, email: "stranger@example.com", "cognito:groups": ["admin"] } }), denial: NOT_FOUND },
  { name: "admin group + allow-listed, but native sign-in (not Google)", token: signIdToken({ claims: { email: OWNER, "cognito:groups": ["admin"] } }), denial: NOT_FOUND },
  { name: "admin group + allow-listed + a Google link, but a merged native user", token: signIdToken({ claims: { email: OWNER, "cognito:groups": ["admin"], identities: GOOGLE.identities } }), denial: NOT_FOUND },
  { name: "everything right except the email is unverified", token: signIdToken({ claims: { ...GOOGLE, email: OWNER, email_verified: false, "cognito:groups": ["admin"] } }), denial: NOT_FOUND },
  { name: "a forged admin token (wrong signing key)", token: signIdToken({ signWithWrongKey: true, claims: { ...GOOGLE, email: OWNER, "cognito:groups": ["admin"] } }), denial: SIGN_IN },
  { name: "an expired admin token", token: signIdToken({ expiresInSeconds: -5, claims: { ...GOOGLE, email: OWNER, "cognito:groups": ["admin"] } }), denial: SIGN_IN },
  { name: "an admin token from another app client", token: signIdToken({ claims: { ...GOOGLE, aud: "someone-elses-client", email: OWNER, "cognito:groups": ["admin"] } }), denial: SIGN_IN },
  { name: "an admin token from another user pool", token: signIdToken({ claims: { ...GOOGLE, iss: TEST_ISSUER.replace("TESTPOOL", "OTHERPOOL"), email: OWNER, "cognito:groups": ["admin"] } }), denial: SIGN_IN },
  { name: "an access token presented as an ID token", token: signIdToken({ claims: { ...GOOGLE, token_use: "access", email: OWNER, "cognito:groups": ["admin"] } }), denial: SIGN_IN },
  { name: "garbage in the cookie", token: "not.a.jwt", denial: SIGN_IN },
];

let all: Awaited<ReturnType<typeof entries>>;

beforeEach(async () => {
  touched.length = 0;
  jar.clear();
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("DATABASE_URL", "postgres://u:p@localhost:5432/x");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_abc");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_abc");
  vi.stubEnv("AWS_REGION", "us-west-2");
  vi.stubEnv("IMAGES_BUCKET", "b");
  vi.stubEnv("IMAGES_CDN_URL", "https://cdn.example.test");
  vi.stubEnv("SES_FROM_EMAIL", "shop@example.test");
  vi.stubEnv("COGNITO_USER_POOL_ID", "us-west-2_TESTPOOL");
  vi.stubEnv("COGNITO_CLIENT_ID", "test-client-id");
  vi.stubEnv("COGNITO_DOMAIN", "https://auth.example.test/");
  vi.stubEnv("ADMIN_EMAILS", "Owner@Example.com, second@example.com");
  vi.stubEnv("PASSWORD_RESET_SECRET", "test-password-reset-secret-0123456789");
  vi.stubEnv("SHIPPO_API_TOKEN", "shippo_test_abc");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://shop.example.com");
  vi.stubEnv("DEV_AUTH_USER", "");
  vi.stubGlobal("fetch", fetchMock);
  resetEnvCache();
  all ??= await entries();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetEnvCache();
});

describe("discovery finds the whole admin surface", () => {
  it("lists the actions, routes, pages and the layout", async () => {
    const found = await entries();
    expect(found.actions.length).toBeGreaterThanOrEqual(39);
    expect(found.routes.map((r) => r.label)).toEqual(
      expect.arrayContaining([
        "route GET src/app/admin/orders/print/labels/route.ts",
        "route GET src/app/admin/orders/print/packing-slips/route.ts",
      ]),
    );
    expect(found.pages.length).toBeGreaterThanOrEqual(14);
    // Every action module the filesystem scan found is represented (returns actions live under /admin/returns).
    expect(found.actions.some((a) => a.label.startsWith("action src/lib/admin/returns/actions.ts"))).toBe(true);
  });
});

describe.each(visitors)("as: $name", (visitor) => {
  beforeEach(() => {
    if (visitor.token) jar.set(ID_TOKEN_COOKIE, visitor.token);
  });

  for (const kind of ["actions", "routes", "pages"] as const) {
    it(`every admin ${kind.slice(0, -1)} stops before doing anything`, async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      expect(all[kind].length).toBeGreaterThan(0);
      for (const entry of all[kind]) {
        touched.length = 0;
        await expect(entry.call(), entry.label).rejects.toThrow(visitor.denial);
        expect(touched, `${entry.label} touched ${touched.join(", ")}`).toEqual([]);
      }
    });
  }
});

describe("control: a genuine admin is NOT stopped (so the denials above are real)", () => {
  it("lets a Google admin on the allow-list through every guard, so the handler goes on to do its work", async () => {
    jar.set(
      ID_TOKEN_COOKIE,
      signIdToken({ claims: { ...GOOGLE, email: OWNER, "cognito:groups": ["admin"] } }),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const entry of [...all.actions, ...all.routes]) {
      const outcome = await entry.call().then(
        () => "returned",
        (error: Error) => error.message,
      );
      expect(outcome, entry.label).not.toMatch(/^(NOT_FOUND|REDIRECT )/);
    }
  });
});

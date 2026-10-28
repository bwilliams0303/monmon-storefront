import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Static guard: the /admin layout check is not enough (layouts do not re-run on client
// navigation, and server actions and route handlers are reachable directly by URL or
// POST). So every admin page, layout and route handler, and every server action an
// admin screen can call, must itself start by awaiting requireAdmin(). The runtime
// tests (actions.test.ts, orders/actions.test.ts, print/routes.test.ts) check the
// behavior of today's actions; this test finds new files and new exports automatically,
// so one added later without the check fails CI.

const ROOT = join(__dirname, "..", "..", "..");
const ADMIN_APP = join(ROOT, "src", "app", "admin");
const SRC = join(ROOT, "src");

const NEXT_ENTRY_FILES = new Set(["page.tsx", "layout.tsx", "template.tsx", "route.ts", "default.tsx"]);
const HTTP_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

function parse(path: string): ts.SourceFile {
  return ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
}

function isUseServerModule(source: ts.SourceFile): boolean {
  const first = source.statements[0];
  return (
    !!first &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === "use server"
  );
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return (ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined)?.some((m) => m.kind === kind) ?? false;
}

type ExportedFunction = { name: string; body: ts.Node | undefined };

/** Exported functions (declarations and `export const x = async () => ...`), plus the default export. */
function exportedFunctions(source: ts.SourceFile): ExportedFunction[] {
  const found: ExportedFunction[] = [];
  for (const statement of source.statements) {
    if (!hasModifier(statement, ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isFunctionDeclaration(statement)) {
      const isDefault = hasModifier(statement, ts.SyntaxKind.DefaultKeyword);
      found.push({ name: isDefault ? "default" : (statement.name?.text ?? "default"), body: statement.body });
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const init = declaration.initializer;
        if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
          found.push({ name: declaration.name.getText(source), body: init.body });
        }
      }
    }
  }
  return found;
}

// Pages may read their route params first (the returnTo path needs the id); nothing else.
const ROUTE_PROPS = /^(\w+\.)?(params|searchParams)$/;

/** The text of the first `await` in source order, e.g. "requireAdmin()", skipping route params. */
function firstAwait(body: ts.Node | undefined): string | null {
  if (!body) return null;
  let result: string | null = null;
  const visit = (node: ts.Node) => {
    if (result !== null) return;
    if (ts.isAwaitExpression(node) && !ROUTE_PROPS.test(node.expression.getText())) {
      result = node.expression.getText();
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return result;
}

function startsWithRequireAdmin(body: ts.Node | undefined): boolean {
  return /^requireAdmin\(/.test(firstAwait(body) ?? "");
}

const rel = (path: string) => relative(ROOT, path).split(sep).join("/");

const adminEntries = walk(ADMIN_APP)
  .filter((path) => NEXT_ENTRY_FILES.has(path.split(sep).pop()!))
  .flatMap((path) => {
    const source = parse(path);
    const isRoute = path.endsWith(`${sep}route.ts`);
    return exportedFunctions(source)
      .filter((fn) => (isRoute ? HTTP_METHODS.has(fn.name) : fn.name === "default"))
      .map((fn) => ({ label: `${rel(path)}: ${fn.name}`, body: fn.body }));
  });

// Server actions anywhere under an admin folder, plus any action module that imports
// requireAdmin (it is admin-only by intent, so all of its exports must be guarded).
const adminActions = walk(SRC)
  .map((path) => ({ path, source: parse(path) }))
  .filter(({ source }) => isUseServerModule(source))
  .filter(({ path, source }) => /[\\/]admin[\\/]/.test(path) || source.text.includes("requireAdmin"))
  .flatMap(({ path, source }) =>
    exportedFunctions(source).map((fn) => ({ label: `${rel(path)}: ${fn.name}`, body: fn.body })),
  );

describe("every admin page and route handler awaits requireAdmin() first", () => {
  it("finds the admin pages (guards against an empty list)", () => {
    expect(adminEntries.length).toBeGreaterThanOrEqual(14);
  });

  it.each(adminEntries.map((e) => [e.label, e] as const))("%s", (_label, { body }) => {
    expect(startsWithRequireAdmin(body)).toBe(true);
  });
});

describe("every admin server action awaits requireAdmin() first", () => {
  it("finds the admin actions (guards against an empty list)", () => {
    expect(adminActions.length).toBeGreaterThanOrEqual(29);
  });

  it.each(adminActions.map((a) => [a.label, a] as const))("%s", (_label, { body }) => {
    expect(startsWithRequireAdmin(body)).toBe(true);
  });
});

// Coverage guard. The checks above only look at modules that are already under /admin or
// already import requireAdmin, so a brand new server-action module or route handler elsewhere
// in src/ that forgot the check would never be examined. This one lists EVERY "use server"
// module and route.ts and fails unless the file calls requireAdmin() or is on the allow-list
// below. The allow-list is the complete set of public or customer-facing entry points.
// Adding to it is a deliberate act: state why the module is safe without an admin check
// (and, if it is customer-only, that it checks the customer itself).
const NOT_ADMIN_ONLY: Record<string, string> = {
  "src/lib/cart/actions.ts": "public: cart cookie, prices are re-read from the database",
  "src/lib/cart/discount-actions.ts": "public: applies a discount code in the cart; rate limited, re-checked server-side at checkout",
  "src/lib/checkout/actions.ts": "public or signed-in customer: starts a Stripe Checkout session",
  "src/lib/reviews/actions.ts": "signed-in customer: reviews their own purchases",
  "src/lib/newsletter/actions.ts": "public: newsletter sign-up and unsubscribe",
  "src/lib/support/actions.ts": "public: contact form; honeypot, signed time token, rate limits and optional CAPTCHA",
  "src/lib/orders/cancel-actions.ts": "signed-in customer: cancels their own order within the hour",
  "src/lib/auth/password-reset/actions.ts": "public: emailed-code password reset, rate limited",
  "src/app/auth/login/start/route.ts": "public: starts the Cognito sign-in",
  "src/app/auth/callback/route.ts": "public: Cognito redirects back here, state and PKCE checked",
  "src/app/auth/refresh/route.ts": "public: refreshes the caller's own session cookie",
  "src/app/auth/logout/route.ts": "public: signs the caller out (same-origin POST only)",
  "src/app/api/webhooks/stripe/route.ts": "public: authenticated by the Stripe signature",
  "src/app/email-images/[file]/route.ts": "public: product images embedded in emails",
  "src/app/checkout/cancel/route.ts": "public: customer abandons checkout and releases their hold",
};

function callsRequireAdmin(source: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node) => {
    if (found) return;
    if (ts.isCallExpression(node) && node.expression.getText(source) === "requireAdmin") found = true;
    else ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const entryModules = walk(SRC)
  .map((path) => ({ file: rel(path), source: parse(path), path }))
  .filter(({ path, source }) => isUseServerModule(source) || path.endsWith(`${sep}route.ts`));

describe("every server action module and route handler is admin-guarded or deliberately public", () => {
  it("finds the modules (guards against an empty list)", () => {
    expect(entryModules.length).toBeGreaterThanOrEqual(24);
  });

  it.each(entryModules.map((m) => [m.file, m] as const))("%s", (file, { source }) => {
    const allowed = file in NOT_ADMIN_ONLY;
    // Either it calls requireAdmin, or someone listed it as public/customer on purpose.
    // Add new public modules to NOT_ADMIN_ONLY above, with the reason.
    expect(callsRequireAdmin(source) || allowed).toBe(true);
  });

  it("keeps the allow-list honest: every entry still exists and none of them is an admin module", () => {
    const files = new Set(entryModules.map((m) => m.file));
    for (const file of Object.keys(NOT_ADMIN_ONLY)) {
      expect(files.has(file), `${file} is on the allow-list but is not a server-action module or route`).toBe(true);
      expect(file, "admin modules must call requireAdmin, not be allow-listed").not.toMatch(/\/admin\//);
    }
  });
});

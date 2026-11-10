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

/** True if the subtree does work: any call, `new`, tagged template or await other than reading route params. */
function doesWork(node: ts.Node): boolean {
  let found = false;
  const visit = (n: ts.Node) => {
    if (found) return;
    if (ts.isAwaitExpression(n) && ROUTE_PROPS.test(n.expression.getText())) return;
    if (ts.isAwaitExpression(n) || ts.isCallExpression(n) || ts.isNewExpression(n) || ts.isTaggedTemplateExpression(n)) {
      found = true;
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

function isRequireAdminAwait(node: ts.Node | undefined): boolean {
  return (
    !!node &&
    ts.isAwaitExpression(node) &&
    ts.isCallExpression(node.expression) &&
    node.expression.expression.getText() === "requireAdmin"
  );
}

/**
 * Strict form of "starts with requireAdmin()": the first statement of the function body that does
 * any work is a top-level `await requireAdmin(...)` (or `const x = await requireAdmin(...)`). Not
 * inside an `if`, not after a parse, a DB read or any other call. Reading route params first is fine.
 */
function startsWithRequireAdmin(body: ts.Node | undefined): boolean {
  if (!body || !ts.isBlock(body)) return false;
  for (const statement of body.statements) {
    if (!doesWork(statement)) continue;
    if (ts.isExpressionStatement(statement)) return isRequireAdminAwait(statement.expression);
    if (ts.isVariableStatement(statement)) {
      const declarations = statement.declarationList.declarations;
      return declarations.length === 1 && isRequireAdminAwait(declarations[0].initializer);
    }
    return false;
  }
  return false;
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
  "src/app/pulse/route.ts": "public: forwards browser error reports to Sentry; own DSN only, size capped, rate limited",
  "src/app/health/route.ts": "public: uptime check; says only ok or not",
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

// ---- Gaps the checks above would not see on their own ----

/** Every export of a module, so unexpected shapes (re-exports, wrapped handlers) are visible. */
function exportShapes(source: ts.SourceFile): { name: string; ok: boolean }[] {
  const shapes: { name: string; ok: boolean }[] = [];
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement)) {
      // `export type { X }` is harmless; `export { a }`, `export { a } from`, `export *` are not seen by the guard.
      shapes.push({ name: statement.getText(source).slice(0, 60), ok: statement.isTypeOnly });
    } else if (ts.isExportAssignment(statement)) {
      shapes.push({ name: "export =/default expression", ok: false });
    } else if (hasModifier(statement, ts.SyntaxKind.ExportKeyword)) {
      if (ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement)) continue;
      if (ts.isFunctionDeclaration(statement)) shapes.push({ name: statement.name?.text ?? "default", ok: true });
      else if (ts.isVariableStatement(statement)) {
        for (const d of statement.declarationList.declarations) {
          const init = d.initializer;
          shapes.push({
            name: d.name.getText(source),
            ok: !!init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)),
          });
        }
      } else shapes.push({ name: statement.getText(source).slice(0, 60), ok: false });
    }
  }
  return shapes;
}

function entryFilesUnderAdmin() {
  return walk(ADMIN_APP).filter((path) => NEXT_ENTRY_FILES.has(path.split(sep).pop()!));
}

// Next's own config exports (not entry points).
const NEXT_CONFIG_EXPORTS =
  /^(metadata|generateMetadata|dynamic|revalidate|viewport|runtime|maxDuration|preferredRegion|fetchCache|dynamicParams)$/;

describe("the guard cannot be sidestepped by how a module is written", () => {
  it("only TypeScript sources live under src/ (the scans only read .ts and .tsx)", () => {
    const stray: string[] = [];
    const scan = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) scan(path);
        else if (/\.(jsx?|mjs|cjs)$/.test(name)) stray.push(rel(path));
      }
    };
    scan(SRC);
    expect(stray).toEqual([]);
  });

  it("admin pages, layouts and routes export only plain functions (no re-exports or wrapped handlers)", () => {
    const bad = entryFilesUnderAdmin().flatMap((path) =>
      exportShapes(parse(path))
        .filter((shape) => !shape.ok && !NEXT_CONFIG_EXPORTS.test(shape.name))
        .map((shape) => `${rel(path)}: ${shape.name}`),
    );
    expect(bad).toEqual([]);
  });

  it("every admin route.ts exports only HTTP method handlers (a stray helper export is a surprise)", () => {
    const routes = entryFilesUnderAdmin().filter((p) => p.endsWith(`${sep}route.ts`));
    expect(routes.length).toBeGreaterThanOrEqual(2);
    for (const path of routes) {
      const names = exportShapes(parse(path)).map((shape) => shape.name);
      expect(names.length, rel(path)).toBeGreaterThan(0);
      for (const name of names) {
        expect(HTTP_METHODS.has(name) || NEXT_CONFIG_EXPORTS.test(name), `${rel(path)} exports ${name}`).toBe(true);
      }
    }
  });

  it("every export of a server-action module is a plain async function (the guard only sees those)", () => {
    const bad = walk(SRC).flatMap((path) => {
      const source = parse(path);
      if (!isUseServerModule(source)) return [];
      return exportShapes(source)
        .filter((shape) => !shape.ok)
        .map((shape) => `${rel(path)}: ${shape.name}`);
    });
    expect(bad).toEqual([]);
  });

  it('has no inline "use server" function anywhere (the module-level scan would miss it)', () => {
    const inline: string[] = [];
    for (const path of walk(SRC)) {
      const source = parse(path);
      const visit = (node: ts.Node) => {
        if (
          ts.isExpressionStatement(node) &&
          ts.isStringLiteral(node.expression) &&
          node.expression.text === "use server" &&
          node.parent !== source
        ) {
          inline.push(rel(path));
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect(inline).toEqual([]);
  });

  it("every requireAdmin the app calls is the real one from @/lib/auth/dal, not a local look-alike", () => {
    const bad: string[] = [];
    for (const path of walk(SRC)) {
      if (rel(path) === "src/lib/auth/dal.ts") continue;
      const source = parse(path);
      if (!callsRequireAdmin(source)) continue;
      const imported = source.statements.some(
        (statement) =>
          ts.isImportDeclaration(statement) &&
          ts.isStringLiteral(statement.moduleSpecifier) &&
          statement.moduleSpecifier.text === "@/lib/auth/dal" &&
          /\brequireAdmin\b/.test(statement.importClause?.getText(source) ?? ""),
      );
      if (!imported) bad.push(rel(path));
    }
    expect(bad).toEqual([]);
  });

  it("no route handler outside src/app/admin has admin in its path (admin data is served only from /admin)", () => {
    const routesOutside = walk(SRC)
      .filter((path) => path.endsWith(`${sep}route.ts`) && !path.startsWith(ADMIN_APP))
      .map(rel)
      .filter((file) => /admin/i.test(file));
    expect(routesOutside).toEqual([]);
  });
});

describe("the checker itself rejects the unsafe shapes (so a loosened rule fails here)", () => {
  const bodyOf = (code: string) => {
    const source = ts.createSourceFile("x.ts", code, ts.ScriptTarget.Latest, true);
    return (source.statements[0] as ts.FunctionDeclaration).body;
  };

  it("accepts: params read first, then the guard", () => {
    expect(
      startsWithRequireAdmin(bodyOf("async function f(p){ const { id } = await p.params; await requireAdmin(`/a/${id}`); work(); }")),
    ).toBe(true);
    expect(startsWithRequireAdmin(bodyOf("async function f(){ const s = await requireAdmin(); work(s); }"))).toBe(true);
  });

  it("rejects: parsing or a DB call before the guard", () => {
    expect(startsWithRequireAdmin(bodyOf("async function f(d){ const x = schema.parse(d); await requireAdmin(); }"))).toBe(false);
    expect(startsWithRequireAdmin(bodyOf("async function f(){ const r = getDb(); await requireAdmin(); }"))).toBe(false);
    expect(startsWithRequireAdmin(bodyOf("async function f(){ await load(); await requireAdmin(); }"))).toBe(false);
  });

  it("rejects: a conditional, un-awaited, missing or shadowed guard", () => {
    expect(startsWithRequireAdmin(bodyOf("async function f(x){ if (x) { await requireAdmin(); } work(); }"))).toBe(false);
    expect(startsWithRequireAdmin(bodyOf("async function f(){ requireAdmin(); work(); }"))).toBe(false);
    expect(startsWithRequireAdmin(bodyOf("async function f(){ work(); }"))).toBe(false);
    expect(startsWithRequireAdmin(bodyOf("async function f(){ await other.requireAdmin(); }"))).toBe(false);
    expect(startsWithRequireAdmin(bodyOf("async function f(){ await Promise.all([requireAdmin(), work()]); }"))).toBe(false);
  });
});

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Static guard for the customer side, in the spirit of src/lib/admin/admin-guard.test.ts. The
// sign-in check must happen on the server, inside each page and action: the proxy only looks for a
// cookie, and a "use client" component can be edited in the browser. So:
//   1. every page under /account awaits requireCustomer()/requireUser() before doing anything;
//   2. every customer-only server action starts with that check (or getSession() and a null check);
//   3. every server action is either admin-only, one of those, or listed here as public on purpose,
//      so a new action cannot slip in without somebody saying which it is;
//   4. customer data is always read with the signed-in customer's id (`customer.id`), never an id
//      that came from the request;
//   5. no "use client" file imports the database, the session or Stripe.
// The runtime proof that customer A cannot reach customer B's data is customer-isolation.test.ts.

const ROOT = join(__dirname, "..", "..", "..");
const SRC = join(ROOT, "src");
const rel = (path: string) => relative(ROOT, path).split(sep).join("/");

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

function hasDirective(source: ts.SourceFile, directive: string): boolean {
  const first = source.statements[0];
  return (
    !!first &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === directive
  );
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return (ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined)?.some((m) => m.kind === kind) ?? false;
}

type ExportedFunction = { name: string; body: ts.Node | undefined };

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

// A page may read its route params first (the returnTo path needs the id); nothing else.
const ROUTE_PROPS = /^(\w+\.)?(params|searchParams)$/;

/** The text of the first `await` in source order, skipping route params, e.g. "requireCustomer(...)". */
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

/** The statements of a function body (a block), else none. */
function statementsOf(body: ts.Node | undefined): readonly ts.Statement[] {
  return body && ts.isBlock(body) ? body.statements : [];
}

/** First await is requireCustomer()/requireUser(): both redirect a signed-out visitor themselves. */
function startsWithRequire(body: ts.Node | undefined): boolean {
  return /^require(Customer|User)\(/.test(firstAwait(body) ?? "");
}

/**
 * The other accepted shape: `const session = await getSession();` as the first awaiting statement,
 * with an `if (!session)` that returns or throws right after it.
 */
function startsWithSessionNullCheck(body: ts.Node | undefined): boolean {
  if (!/^getSession\(/.test(firstAwait(body) ?? "")) return false;
  const statements = statementsOf(body);
  const at = statements.findIndex((s) => /await getSession\(/.test(s.getText()));
  const next = statements[at + 1];
  return at >= 0 && !!next && ts.isIfStatement(next) && next.expression.getText() === "!session";
}

const customerGuarded = (body: ts.Node | undefined) => startsWithRequire(body) || startsWithSessionNullCheck(body);

// ---- 1. Account pages ----

const accountPages = walk(join(SRC, "app", "account")).filter((path) => /[\\/](page|layout)\.tsx$/.test(path));
const pageFunctions = accountPages.flatMap((path) =>
  exportedFunctions(parse(path))
    .filter((fn) => fn.name === "default")
    .map((fn) => ({ label: rel(path), body: fn.body })),
);

describe("every /account page awaits requireCustomer() or requireUser() first", () => {
  it("finds the pages (guards against an empty list)", () => {
    expect(pageFunctions.length).toBeGreaterThanOrEqual(2);
  });

  it.each(pageFunctions.map((p) => [p.label, p] as const))("%s", (_label, { body }) => {
    expect(startsWithRequire(body)).toBe(true);
  });

  it("has no route handlers under /account (they would need their own check)", () => {
    expect(walk(join(SRC, "app", "account")).filter((path) => /route\.tsx?$/.test(path))).toEqual([]);
  });
});

// ---- 2 and 3. Server actions ----

/** Customer-only actions: each must pass `customerGuarded`. */
const CUSTOMER_ACTIONS: Record<string, string[]> = {
  "src/lib/orders/cancel-actions.ts": ["cancelOrderAction"],
  "src/lib/reviews/actions.ts": ["submitReviewAction"],
};

/** Actions anyone may call, each with the reason that is safe. Adding one is a deliberate act. */
const PUBLIC_BY_DESIGN: Record<string, string> = {
  "src/lib/orders/cancel-actions.ts:cancelGuestOrderAction":
    "guest order only: the private link token is the authorization, an account's order is refused",
  "src/lib/cart/actions.ts:addToCartAction": "cart cookie; variant and quantity validated, prices re-read from the database",
  "src/lib/cart/actions.ts:addBandanaAction": "cart cookie; same checks as addToCartAction",
  "src/lib/cart/actions.ts:setQuantityAction": "cart cookie; the visitor's own cart",
  "src/lib/cart/actions.ts:removeFromCartAction": "cart cookie; the visitor's own cart",
  "src/lib/cart/discount-actions.ts:applyDiscountAction": "rate limited; the customer is read from the session, never the form",
  "src/lib/cart/discount-actions.ts:removeDiscountAction": "clears the visitor's own discount cookie",
  "src/lib/checkout/actions.ts:checkoutAction": "no input; cart cookie plus the session (guests allowed); identity comes from getSession",
  "src/lib/checkout/actions.ts:finishCheckoutAction": "only acts for the session id in this browser's own pending cookie",
  "src/lib/newsletter/actions.ts:joinListAction": "public sign-up form; rate limited",
  "src/lib/support/actions.ts:sendContactMessageAction": "public contact form; reads no customer data",
  "src/lib/auth/password-reset/actions.ts:requestPasswordResetAction": "public; emailed code, same answer for every address",
  "src/lib/auth/password-reset/actions.ts:resetPasswordAction": "public; needs the emailed code, rate limited",
};

const actionFunctions = walk(SRC)
  .map((path) => ({ path, source: parse(path) }))
  .filter(({ source }) => hasDirective(source, "use server"))
  // Admin-only modules are guarded by admin-guard.test.ts.
  .filter(({ path, source }) => !/[\\/]admin[\\/]/.test(path) && !source.text.includes("requireAdmin"))
  .flatMap(({ path, source }) =>
    exportedFunctions(source).map((fn) => ({ file: rel(path), name: fn.name, body: fn.body })),
  );

describe("every non-admin server action is customer-guarded or public on purpose", () => {
  it("finds the actions (guards against an empty list)", () => {
    expect(actionFunctions.length).toBeGreaterThanOrEqual(12);
  });

  it.each(actionFunctions.map((a) => [`${a.file}:${a.name}`, a] as const))("%s", (key, action) => {
    const isCustomerOnly = CUSTOMER_ACTIONS[action.file]?.includes(action.name) ?? false;
    const isPublic = key in PUBLIC_BY_DESIGN;
    // Exactly one: a customer-only action must also not be listed as public.
    expect(isCustomerOnly !== isPublic, `${key} must be in CUSTOMER_ACTIONS or PUBLIC_BY_DESIGN (not both)`).toBe(true);
    if (isCustomerOnly) expect(customerGuarded(action.body), `${key} must check the session first`).toBe(true);
  });

  it("keeps the lists honest: every entry still exists", () => {
    const keys = new Set(actionFunctions.map((a) => `${a.file}:${a.name}`));
    for (const [file, names] of Object.entries(CUSTOMER_ACTIONS)) {
      for (const name of names) expect(keys.has(`${file}:${name}`), `${file}:${name}`).toBe(true);
    }
    for (const key of Object.keys(PUBLIC_BY_DESIGN)) expect(keys.has(key), key).toBe(true);
  });
});

// ---- 4. Customer data is read with the signed-in customer's id ----

/** Readers of customer-owned rows; the second argument must be the session's customer. */
const SCOPED_READERS = new Set(["listCustomerOrders", "getCustomerOrder", "listCustomerStoreCredit", "getReviewTargets"]);

function unscopedCalls(source: ts.SourceFile): string[] {
  const bad: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && SCOPED_READERS.has(node.expression.text)) {
      if (node.arguments[1]?.getText(source) !== "customer.id") bad.push(node.getText(source));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return bad;
}

const scopedFiles = [
  ...walk(join(SRC, "app", "account")),
  join(SRC, "lib", "orders", "cancel-actions.ts"),
].map((path) => ({ file: rel(path), source: parse(path) }));

describe("customer-owned rows are read with customer.id from the server session", () => {
  it.each(scopedFiles.map((f) => [f.file, f] as const))("%s", (_file, { source }) => {
    expect(unscopedCalls(source)).toEqual([]);
  });

  it("spots a reader called with some other id (the check itself works)", () => {
    const sample = ts.createSourceFile(
      "x.ts",
      "getCustomerOrder(db, params.customerId, id); getCustomerOrder(db, customer.id, id);",
      ts.ScriptTarget.Latest,
      true,
    );
    expect(unscopedCalls(sample)).toEqual(["getCustomerOrder(db, params.customerId, id)"]);
  });
});

// ---- 5. Client components gate nothing ----

const SERVER_ONLY_MODULES = [
  /^@\/lib\/db(\/|$)/,
  /^@\/lib\/stripe(\/|$)/,
  /^@\/lib\/env$/,
  /^@\/lib\/auth\/(dal|customer|request-customer|orders|session|tokens|verifier|cookies|config|dev)$/,
];

const clientModules = walk(SRC)
  .map((path) => ({ file: rel(path), source: parse(path) }))
  .filter(({ source }) => hasDirective(source, "use client"));

describe('"use client" files never import the database, the session or Stripe', () => {
  it("finds the client components (guards against an empty list)", () => {
    expect(clientModules.length).toBeGreaterThanOrEqual(20);
  });

  it.each(clientModules.map((m) => [m.file, m] as const))("%s", (_file, { source }) => {
    const imported = source.statements.flatMap((s) =>
      ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && !s.importClause?.isTypeOnly
        ? [s.moduleSpecifier.text]
        : [],
    );
    expect(imported.filter((spec) => SERVER_ONLY_MODULES.some((rule) => rule.test(spec)))).toEqual([]);
  });
});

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

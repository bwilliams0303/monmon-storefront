import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Import-boundary test. It reads every source file with the TypeScript compiler API (like
// admin-guard.test.ts) and checks who may import whom, so a layering mistake fails CI instead
// of surfacing as a broken Lambda bundle, a client bundle that pulls in the database, or an
// import cycle. The rules (R1 to R8, R10) come from the ARCH findings in the architecture audit.
//
// "Kernel" files are the pure ones: no `server-only`, no database, no framework. Anyone may
// import them, so client components, the schema, Lambda jobs and plain-Node scripts can share
// them. A kernel file may only import other kernel files, a few tiny helpers and npm packages.
//
// Only RUNTIME imports count for the runtime rules: `import type`, `export type` and imports
// where every specifier is `type X` are erased by the compiler and are ignored there.
// Allow-lists are exact: an entry that no longer breaks its rule fails the test, so the lists
// only ever shrink.

const ROOT = join(__dirname, "..", "..");

// ---------------------------------------------------------------------------------------
// Reading the source tree
// ---------------------------------------------------------------------------------------

const toPosix = (path: string) => relative(ROOT, path).split(sep).join("/");

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [toPosix(path)] : [];
  });
}

const FILES = [...walk(join(ROOT, "src")), ...walk(join(ROOT, "scripts"))].filter(
  (file) => !file.startsWith("src/test/"),
);
const FILE_SET = new Set(FILES);

const sourceCache = new Map<string, ts.SourceFile>();
function parse(file: string): ts.SourceFile {
  let source = sourceCache.get(file);
  if (!source) {
    source = ts.createSourceFile(file, readFileSync(join(ROOT, file), "utf8"), ts.ScriptTarget.Latest, true);
    sourceCache.set(file, source);
  }
  return source;
}

type Import = {
  spec: string;
  /** Erased at build time: `import type`, `export type`, or every named specifier is `type X`. */
  typeOnly: boolean;
  /** Imported value names; "default" for a default import, "*" for a namespace, `export *` or `import()`. */
  names: string[];
  /** The repo file the specifier resolves to, when it is an internal path. */
  target: string | null;
  /** True for `@/...` and relative specifiers, whether or not they resolved. */
  internal: boolean;
};

function resolveTarget(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? posix.join("src", spec.slice(2)) : posix.join(posix.dirname(from), spec);
  for (const suffix of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    if (FILE_SET.has(base + suffix)) return base + suffix;
  }
  return null;
}

function collectImports(file: string): Import[] {
  const source = parse(file);
  const found: Import[] = [];
  const add = (spec: string, typeOnly: boolean, names: string[]) => {
    const internal = spec.startsWith("@/") || spec.startsWith(".");
    found.push({ spec, typeOnly, names, internal, target: internal ? resolveTarget(file, spec) : null });
  };
  const nameOf = (e: ts.ImportSpecifier | ts.ExportSpecifier) => (e.propertyName ?? e.name).text;
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      const named = bindings && ts.isNamedImports(bindings) ? bindings.elements : [];
      const typeOnly =
        !!clause &&
        (clause.isTypeOnly ||
          (!clause.name && !!bindings && ts.isNamedImports(bindings) && named.length > 0 && named.every((e) => e.isTypeOnly)));
      const names: string[] = [];
      if (clause?.name) names.push("default");
      if (bindings && ts.isNamespaceImport(bindings)) names.push("*");
      for (const e of named) if (!e.isTypeOnly) names.push(nameOf(e));
      add(node.moduleSpecifier.text, typeOnly, names);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.exportClause;
      const named = clause && ts.isNamedExports(clause) ? clause.elements : [];
      const typeOnly = node.isTypeOnly || (named.length > 0 && named.every((e) => e.isTypeOnly));
      const names = clause && ts.isNamedExports(clause) ? named.filter((e) => !e.isTypeOnly).map(nameOf) : ["*"];
      add(node.moduleSpecifier.text, typeOnly, names);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      add(node.arguments[0].text, false, ["*"]);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const IMPORTS = new Map(FILES.map((file) => [file, collectImports(file)] as const));
const importsOf = (file: string) => IMPORTS.get(file) ?? [];
const runtimeImports = (file: string) => importsOf(file).filter((i) => !i.typeOnly);

function isUseServerModule(source: ts.SourceFile): boolean {
  const first = source.statements[0];
  return !!first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === "use server";
}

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

/** Compares what a rule found with an exact allow-list; stale entries and new offenders both fail. */
function diffAllowList(allow: Record<string, string>, actual: Iterable<string>, rule: string): string[] {
  const actualSet = new Set(actual);
  return [
    ...[...actualSet]
      .filter((file) => !(file in allow))
      .sort()
      .map((file) => `${file}: breaks ${rule} and is not on the allow-list`),
    ...Object.keys(allow)
      .filter((file) => !actualSet.has(file))
      .map((file) => `${file}: is on the ${rule} allow-list but no longer breaks it, remove it from the allow-list`),
  ];
}

// ---------------------------------------------------------------------------------------
// The kernel
// ---------------------------------------------------------------------------------------

const KERNEL = [
  "src/lib/orders/status.ts",
  "src/lib/orders/cancel-window.ts",
  "src/lib/orders/display.ts",
  "src/lib/returns/reasons.ts",
  "src/lib/shipping/service.ts",
  "src/lib/support/constants.ts",
  "src/lib/policies/business-facts.ts",
  "src/lib/checkout/free-shipping.ts",
  "src/lib/cart/free-bandana.ts",
];
const KERNEL_SET = new Set(KERNEL);

// Tiny pure helpers a kernel file may also use (they import nothing internal themselves).
const KERNEL_ALLOWED_DEPS = ["src/lib/store-config.ts", "src/lib/site.ts", "src/lib/catalog/format.ts"];

// ---------------------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------------------

describe("R1: lib and jobs never import the app or the components", () => {
  it("no file under src/lib or src/jobs imports src/app or src/components", () => {
    const bad = FILES.filter((f) => f.startsWith("src/lib/") || f.startsWith("src/jobs/")).flatMap((file) =>
      importsOf(file)
        .filter((i) => i.target && (i.target.startsWith("src/app/") || i.target.startsWith("src/components/")))
        .map((i) => `${file}: ${i.spec} (${i.target})`),
    );
    expect(bad).toEqual([]);
  });
});

/**
 * Follows runtime imports from the entries through internal files. Returns each reached file with
 * the chain that led to it, plus any internal runtime specifier that did not resolve to a file.
 */
function runtimeClosure(entries: string[]) {
  const chains = new Map<string, string[]>();
  const unresolved: string[] = [];
  const queue = [...entries];
  for (const entry of entries) chains.set(entry, [entry]);
  while (queue.length > 0) {
    const file = queue.shift()!;
    for (const imp of runtimeImports(file)) {
      if (!imp.internal) continue;
      if (!imp.target) {
        if (!/\.(json|css|svg|png)$/.test(imp.spec)) unresolved.push(`${file}: ${imp.spec} (cannot resolve)`);
        continue;
      }
      if (chains.has(imp.target)) continue;
      chains.set(imp.target, [...chains.get(file)!, imp.target]);
      queue.push(imp.target);
    }
  }
  return { chains, unresolved };
}

const chainText = (chain: string[]) => chain.join(" -> ");

describe("R2: Lambda entry points only reach Lambda-safe code", () => {
  const entries = FILES.filter((f) => /^src\/(jobs|auth-triggers)\/[^/]+\.ts$/.test(f));
  const { chains, unresolved } = runtimeClosure(entries);

  it("finds the entry files and walks a real closure (guards against an empty walk)", () => {
    expect(entries).toContain("src/jobs/expire-holds.ts");
    expect(entries.length).toBeGreaterThanOrEqual(6);
    expect(runtimeClosure(["src/jobs/expire-holds.ts"]).chains.size).toBeGreaterThanOrEqual(15);
  });

  it("every runtime import resolves", () => {
    expect(unresolved).toEqual([]);
  });

  it("no reached file imports server-only, next or next/*, or uses an @/ path", () => {
    const bad: string[] = [];
    for (const [file, chain] of chains) {
      for (const imp of runtimeImports(file)) {
        const why =
          imp.spec === "server-only"
            ? 'imports "server-only"'
            : imp.spec === "next" || imp.spec.startsWith("next/")
              ? "imports next"
              : imp.spec.startsWith("@/")
                ? "uses an @/ path (a Lambda bundle needs relative .ts imports)"
                : null;
        if (why) bad.push(`${file}: ${imp.spec} ${why}. Chain: ${chainText(chain)}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("R3: scripts run under plain Node", () => {
  const entries = FILES.filter((f) => /^scripts\/[^/]+\.ts$/.test(f));
  const { chains, unresolved } = runtimeClosure(entries);

  it("finds the scripts", () => {
    expect(entries).toContain("scripts/seed.ts");
    expect(entries).toContain("scripts/migrate.ts");
  });

  it("every runtime import resolves", () => {
    expect(unresolved).toEqual([]);
  });

  it("every reached file uses relative .ts imports and avoids server-only, next and @/ paths", () => {
    const bad: string[] = [];
    for (const [file, chain] of chains) {
      for (const imp of runtimeImports(file)) {
        const why =
          imp.spec === "server-only"
            ? 'imports "server-only"'
            : imp.spec === "next" || imp.spec.startsWith("next/")
              ? "imports next"
              : imp.spec.startsWith("@/")
                ? "uses an @/ path (plain Node cannot resolve it)"
                : imp.spec.startsWith(".") && !imp.spec.endsWith(".ts")
                  ? "is a relative import without .ts (plain Node needs the extension)"
                  : null;
        if (why) bad.push(`${file}: ${imp.spec} ${why}. Chain: ${chainText(chain)}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("R4: kernel files stay pure", () => {
  it("every kernel file exists", () => {
    expect(KERNEL.filter((file) => !FILE_SET.has(file))).toEqual([]);
  });

  it("kernel files and their helpers import only kernel files, helpers and npm packages at runtime", () => {
    const allowed = new Set([...KERNEL, ...KERNEL_ALLOWED_DEPS]);
    const bad = [...KERNEL, ...KERNEL_ALLOWED_DEPS].flatMap((file) =>
      runtimeImports(file)
        .filter((i) => i.internal && !(i.target && allowed.has(i.target)))
        .map((i) => `${file}: ${i.spec}${i.target ? ` (${i.target})` : ""} is not a kernel file or helper`),
    );
    expect(bad).toEqual([]);
  });

  it("the helpers import nothing internal at all", () => {
    const bad = KERNEL_ALLOWED_DEPS.flatMap((file) =>
      importsOf(file)
        .filter((i) => i.internal)
        .map((i) => `${file}: ${i.spec}`),
    );
    expect(bad).toEqual([]);
  });
});

// R5. Module = first folder under src/lib, or the top-level file name. Each kernel file is its
// own node, so folders that hold one kernel file do not look cyclic because of it.
const ALLOWED_CYCLES: { members: string[]; reason: string }[] = [
  {
    members: ["auth", "discounts", "welcome"],
    reason: "first sight of a customer triggers the newsletter and the welcome offer; call-time only",
  },
];

function moduleOf(file: string): string {
  if (KERNEL_SET.has(file)) return `kernel:${file.slice("src/lib/".length)}`;
  const parts = file.slice("src/lib/".length).split("/");
  return parts[0];
}

function moduleGraph() {
  const edges = new Map<string, Map<string, string[]>>();
  const nodes = new Set<string>();
  for (const file of FILES.filter((f) => f.startsWith("src/lib/"))) {
    const from = moduleOf(file);
    nodes.add(from);
    for (const imp of runtimeImports(file)) {
      if (!imp.target || !imp.target.startsWith("src/lib/")) continue;
      const to = moduleOf(imp.target);
      nodes.add(to);
      if (to === from) continue;
      const out = edges.get(from) ?? new Map<string, string[]>();
      out.set(to, [...(out.get(to) ?? []), `${file} -> ${imp.target}`]);
      edges.set(from, out);
    }
  }
  return { nodes: [...nodes].sort(), edges };
}

/** Tarjan's strongly connected components. */
function components(nodes: string[], edges: Map<string, Map<string, string[]>>): string[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const result: string[][] = [];
  const connect = (v: string) => {
    index.set(v, counter);
    low.set(v, counter);
    counter++;
    stack.push(v);
    onStack.add(v);
    for (const w of edges.get(v)?.keys() ?? []) {
      if (!index.has(w)) {
        connect(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, index.get(w)!));
      }
    }
    if (low.get(v) === index.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      result.push(component.sort());
    }
  };
  for (const v of nodes) if (!index.has(v)) connect(v);
  return result;
}

describe("R5: src/lib modules form no new import cycles", () => {
  const { nodes, edges } = moduleGraph();
  const cycles = components(nodes, edges).filter((c) => c.length > 1);
  const key = (members: string[]) => [...members].sort().join(", ");

  it("the graph is not empty", () => {
    expect(nodes.length).toBeGreaterThanOrEqual(20);
  });

  it("has no cycle other than the allowed ones", () => {
    const allowed = new Set(ALLOWED_CYCLES.map((c) => key(c.members)));
    const bad = cycles
      .filter((c) => !allowed.has(key(c)))
      .map((c) => {
        const inside = new Set(c);
        const via = c.flatMap((from) =>
          [...(edges.get(from) ?? [])].filter(([to]) => inside.has(to)).flatMap(([, files]) => files),
        );
        return `new import cycle between modules {${key(c)}}: ${via.join("; ")}`;
      });
    expect(bad).toEqual([]);
  });

  it("every allowed cycle still exists (the list only shrinks)", () => {
    const actual = new Set(cycles.map(key));
    const stale = ALLOWED_CYCLES.filter((c) => !actual.has(key(c.members))).map(
      (c) => `cycle {${key(c.members)}} no longer exists, remove it from ALLOWED_CYCLES`,
    );
    expect(stale).toEqual([]);
  });
});

describe("R6: the admin folder is private to the admin screens", () => {
  const ADMIN_AREAS = ["src/lib/admin/", "src/app/admin/", "src/components/admin/"];

  // Customer-facing code that reaches into src/lib/admin today. Each should move or split.
  const ADMIN_IMPORTERS: Record<string, string> = {
    "src/lib/reviews/actions.ts": "the customer review action reuses an admin helper",
    "src/lib/returns/actions.ts": "the returns actions module holds both customer and admin actions",
    "src/components/reviews/review-form.tsx": "the customer review form reuses an admin helper",
  };

  // "use server" modules that call requireAdmin but live outside src/lib/admin.
  const ADMIN_ACTIONS_OUTSIDE: Record<string, string> = {
    "src/lib/returns/actions.ts": "mixes the admin return actions with the customer ones; split them",
  };

  it("only the allow-listed files outside the admin folders import src/lib/admin", () => {
    const actual = FILES.filter((f) => !ADMIN_AREAS.some((area) => f.startsWith(area))).filter((file) =>
      importsOf(file).some((i) => i.target?.startsWith("src/lib/admin/")),
    );
    expect(diffAllowList(ADMIN_IMPORTERS, actual, "R6 (imports src/lib/admin)")).toEqual([]);
  });

  it('every "use server" module that calls requireAdmin lives under src/lib/admin', () => {
    const actual = FILES.filter((file) => !file.startsWith("src/lib/admin/"))
      .filter((file) => parse(file).text.includes("requireAdmin"))
      .filter((file) => isUseServerModule(parse(file)) && callsRequireAdmin(parse(file)));
    expect(diffAllowList(ADMIN_ACTIONS_OUTSIDE, actual, "R6 (admin server action outside src/lib/admin)")).toEqual([]);
  });
});

describe("R7: the schema file stays a leaf", () => {
  const SCHEMA = "src/lib/db/schema.ts";

  it("exists", () => {
    expect(FILE_SET.has(SCHEMA)).toBe(true);
  });

  it("imports only kernel files (relative, with .ts) and drizzle-orm", () => {
    const bad = importsOf(SCHEMA).flatMap((imp) => {
      if (imp.internal) {
        if (!imp.spec.startsWith(".") || !imp.spec.endsWith(".ts")) return [`${SCHEMA}: ${imp.spec} must be a relative path ending in .ts`];
        if (!imp.target || !KERNEL_SET.has(imp.target)) return [`${SCHEMA}: ${imp.spec} is not a kernel file`];
        return [];
      }
      if (imp.spec === "drizzle-orm" || imp.spec.startsWith("drizzle-orm/")) return [];
      return [`${SCHEMA}: ${imp.spec} is not drizzle-orm`];
    });
    expect(bad).toEqual([]);
  });
});

describe("R8: pages and components do not talk to the database directly", () => {
  // Today's exceptions: each reads the database from the page itself.
  const DB_IN_UI: Record<string, string> = {
    "src/app/health/route.ts": "uptime check runs a query to prove the database answers",
    "src/app/admin/products/new/page.tsx": "reads rows straight from the schema",
    "src/app/admin/emails/page.tsx": "reads rows straight from the schema",
  };

  const DB_MODULES = new Set(["src/lib/db/index.ts", "src/lib/db/schema.ts"]);

  it("only the allow-listed files import drizzle-orm or db values other than getDb", () => {
    const actual = FILES.filter((f) => f.startsWith("src/app/") || f.startsWith("src/components/")).filter((file) =>
      runtimeImports(file).some(
        (imp) =>
          imp.spec === "drizzle-orm" ||
          imp.spec.startsWith("drizzle-orm/") ||
          (!!imp.target && DB_MODULES.has(imp.target) && imp.names.some((name) => name !== "getDb")),
      ),
    );
    expect(diffAllowList(DB_IN_UI, actual, "R8 (database access from src/app or src/components)")).toEqual([]);
  });
});

describe("R10: each outside service has one adapter", () => {
  // needle -> files that may contain it. `import` matches import specifiers; otherwise a text search.
  const ADAPTERS: { what: string; needle: string; mode: "import" | "text"; files: string[] }[] = [
    { what: "the Stripe client", needle: "new Stripe(", mode: "text", files: ["src/lib/stripe.ts", "src/jobs/expire-holds.ts"] },
    { what: "the SES SDK", needle: "@aws-sdk/client-sesv2", mode: "import", files: ["src/lib/email/index.ts"] },
    { what: "the S3 SDK", needle: "@aws-sdk/client-s3", mode: "import", files: ["src/lib/images/storage.ts"] },
    { what: "the Shippo API", needle: "api.goshippo.com", mode: "text", files: ["src/lib/shipping/shippo.ts"] },
    { what: "the Klaviyo API", needle: "a.klaviyo.com", mode: "text", files: ["src/lib/newsletter/klaviyo.ts"] },
  ];

  it.each(ADAPTERS.map((a) => [a.what, a] as const))("only the adapter touches %s", (_what, adapter) => {
    const actual = FILES.filter((file) =>
      adapter.mode === "import"
        ? importsOf(file).some((i) => i.spec === adapter.needle)
        : readFileSync(join(ROOT, file), "utf8").includes(adapter.needle),
    );
    const reason = Object.fromEntries(adapter.files.map((f) => [f, "the adapter"]));
    expect(diffAllowList(reason, actual, `R10 (${adapter.needle})`)).toEqual([]);
  });
});

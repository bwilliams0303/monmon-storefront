// CI's dependency audit: fails on any high or critical advisory in what ships to production,
// except the advisories listed in ACCEPTED below. `npm audit` has no way to skip one advisory, so
// this reads its JSON report instead. Run with `npm run audit:prod`.
//
// Pass --stdin to read a saved `npm audit --json` report instead of running npm (for testing).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Advisories accepted for now. Each needs a reason and a condition for removing it.
const ACCEPTED = {
  // picomatch ReDoS (single-branch repeated extglobs). Affects every release up to 4.0.7, the
  // latest, so there is nothing to upgrade to (checked 2026-11-17). It reaches us only through
  // @sentry/nextjs's build tools (rollup plugins, vite), which match file names at build time and
  // never see customer input. npm's only "fix" is downgrading Sentry from 11 to 8.
  // REMOVE this entry once picomatch ships a patched release and Sentry's tools pick it up.
  "GHSA-fc5q-39xc-vjpf": "picomatch ReDoS, no patched release, build-time only",
};

const FAILING = new Set(["high", "critical"]);

function report() {
  if (process.argv.includes("--stdin")) return readFileSync(0, "utf8");
  try {
    return execFileSync("npm", ["audit", "--omit=dev", "--json"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    // npm exits non-zero when it finds anything; the report is still on stdout.
    if (typeof error.stdout === "string" && error.stdout.trim().startsWith("{")) return error.stdout;
    throw error;
  }
}

const parsed = JSON.parse(report());
if (!parsed.vulnerabilities) {
  console.error("npm audit returned no report:", parsed.error?.summary ?? parsed.message ?? "unknown error");
  process.exit(2);
}

// A package's `via` holds advisories (objects) or the names of packages it inherits one from
// (strings). Only the advisories matter: a package that is "high" purely because it depends on an
// accepted advisory has no advisory of its own.
const advisories = new Map();
for (const entry of Object.values(parsed.vulnerabilities)) {
  for (const via of entry.via ?? []) {
    if (typeof via !== "object" || !FAILING.has(via.severity)) continue;
    const id = /GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}/.exec(via.url ?? "")?.[0] ?? String(via.source);
    advisories.set(id, { id, severity: via.severity, name: via.name, title: via.title, url: via.url });
  }
}

const accepted = [...advisories.values()].filter((a) => a.id in ACCEPTED);
const failing = [...advisories.values()].filter((a) => !(a.id in ACCEPTED));

for (const a of accepted) console.log(`accepted: ${a.id} (${a.name}, ${a.severity}): ${ACCEPTED[a.id]}`);
for (const id of Object.keys(ACCEPTED)) {
  if (!advisories.has(id)) console.log(`note: ${id} is no longer reported; remove it from scripts/audit.mjs`);
}

if (failing.length > 0) {
  for (const a of failing) console.error(`FAIL: ${a.id} (${a.name}, ${a.severity}): ${a.title} ${a.url ?? ""}`);
  process.exit(1);
}
console.log("No high or critical advisories outside the accepted list.");

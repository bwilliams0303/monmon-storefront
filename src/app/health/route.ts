import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { reportError } from "@/lib/monitoring";
import { createHealthCheck } from "./check";

// Node.js runtime (the default), never cached.
export const dynamic = "force-dynamic";

/**
 * Uptime check for an external monitor: 200 {"ok":true} when the database answers `select 1`, else
 * 503 {"ok":false}. Public, so it says nothing else: no error text, version, stage or timing, in the
 * body or the headers. The answer is cached 15 seconds per server instance (see check.ts).
 */
const isHealthy = createHealthCheck({
  query: () => getDb().execute(sql`select 1`),
  report: (error) => reportError(error, { label: "Health check failed", path: "/health", method: "GET", routeType: "route" }),
});

const headers = { "Cache-Control": "no-store" };

export async function GET() {
  const ok = await isHealthy();
  return Response.json({ ok }, { status: ok ? 200 : 503, headers });
}

export async function HEAD() {
  const ok = await isHealthy();
  return new Response(null, { status: ok ? 200 : 503, headers });
}

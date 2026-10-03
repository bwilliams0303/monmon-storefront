import { neonConfig, Pool } from "@neondatabase/serverless";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Local Docker setup: Postgres on 5432, Neon's wsproxy on 5433 (see docker-compose.yml). */
const LOCAL_WS_PROXY_PORT = 5433;

/**
 * Builds a Neon WebSocket pool. Free of `server-only` so scripts (migrate, seed)
 * and tests can share it; app code should use `getDb()` from `./index`.
 *
 * For localhost URLs the driver is pointed at the wsproxy container without TLS.
 * Anything else (Neon) uses the driver defaults. neonConfig is global, so this
 * assumes one DATABASE_URL per process.
 */
export function createPool(connectionString: string): Pool {
  const host = new URL(connectionString).hostname;
  if (LOCAL_HOSTS.has(host)) {
    neonConfig.wsProxy = (h) => `${h}:${LOCAL_WS_PROXY_PORT}/v1`;
    neonConfig.useSecureWebSocket = false;
    neonConfig.pipelineTLS = false;
    neonConfig.pipelineConnect = false;
  }
  return new Pool({ connectionString });
}

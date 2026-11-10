// The logic behind GET /health (see route.ts). Kept out of route.ts because a Next route file may only
// export handlers and route config.

/** How long the database may take to answer `select 1` before the site counts as down. */
export const HEALTH_TIMEOUT_MS = 2_000;
/** A result (good or bad) is reused this long, so a flood of requests cannot hammer the database. */
export const HEALTH_CACHE_MS = 15_000;
/** A failing check reports to monitoring at most this often per server instance. */
export const HEALTH_REPORT_EVERY_MS = 60_000;

type Deps = {
  /** Runs `select 1` (or anything cheap) against the database; rejects if it cannot. */
  query: () => Promise<unknown>;
  /** Called with the failure (never shown to the caller). */
  report: (error: unknown) => void;
  now?: () => number;
  timeoutMs?: number;
};

/**
 * Returns a function that says whether the database answers. The answer is cached in memory for
 * HEALTH_CACHE_MS; callers waiting on a check that is still running share it. Never throws.
 */
export function createHealthCheck({ query, report, now = Date.now, timeoutMs = HEALTH_TIMEOUT_MS }: Deps) {
  let cached: { ok: boolean; at: number } | undefined;
  let running: Promise<boolean> | undefined;
  let lastReportAt = Number.NEGATIVE_INFINITY;

  async function probe(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        query(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Health check: database did not answer within ${timeoutMs} ms`)), timeoutMs);
        }),
      ]);
      return true;
    } catch (error) {
      if (now() - lastReportAt >= HEALTH_REPORT_EVERY_MS) {
        lastReportAt = now();
        try {
          report(error);
        } catch {
          // Reporting must never change the answer.
        }
      }
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  return async function isHealthy(): Promise<boolean> {
    if (cached && now() - cached.at < HEALTH_CACHE_MS) return cached.ok;
    running ??= probe()
      .then((ok) => {
        cached = { ok, at: now() };
        return ok;
      })
      .finally(() => {
        running = undefined;
      });
    return running;
  };
}

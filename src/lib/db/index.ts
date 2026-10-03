import "server-only";
import { drizzle } from "drizzle-orm/neon-serverless";
import { env } from "@/lib/env";
import { createPool } from "./connect";
import * as schema from "./schema";

export * from "./schema";

function createDb() {
  return drizzle({ client: createPool(env().DATABASE_URL), schema });
}

export type Db = ReturnType<typeof createDb>;

let cached: Db | undefined;

/** Lazily created so builds and type checks work without DATABASE_URL. */
export function getDb(): Db {
  cached ??= createDb();
  return cached;
}

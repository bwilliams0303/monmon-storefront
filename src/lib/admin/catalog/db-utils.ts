import "server-only";
import type { Db } from "@/lib/db";

/** The db or a transaction: anything with the four query builders. */
export type Executor = Pick<Db, "select" | "insert" | "update" | "delete">;

/** True for a Postgres unique-violation (23505), optionally for one named constraint/column. */
export function isUniqueViolation(error: unknown, hint?: string): boolean {
  const e = error as { code?: string; constraint?: string; detail?: string; cause?: unknown };
  if (e?.cause && isUniqueViolation(e.cause, hint)) return true;
  if (e?.code !== "23505") return false;
  return hint ? `${e.constraint ?? ""} ${e.detail ?? ""}`.includes(hint) : true;
}

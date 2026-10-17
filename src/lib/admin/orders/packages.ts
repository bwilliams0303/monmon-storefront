import "server-only";
import { asc, eq } from "drizzle-orm";
import { packagePresets, type Db, type PackagePreset } from "@/lib/db";
import type { z } from "zod";
import type { packageSchema } from "./schemas";

export type PackageInput = z.infer<typeof packageSchema>;

export function listPackages(db: Db): Promise<PackagePreset[]> {
  return db.select().from(packagePresets).orderBy(asc(packagePresets.name), asc(packagePresets.id));
}

export async function createPackage(db: Db, input: PackageInput): Promise<PackagePreset> {
  const [created] = await db.insert(packagePresets).values(input).returning();
  return created;
}

/** Returns false when the preset no longer exists. */
export async function updatePackage(db: Db, id: number, input: PackageInput): Promise<boolean> {
  const updated = await db
    .update(packagePresets)
    .set(input)
    .where(eq(packagePresets.id, id))
    .returning({ id: packagePresets.id });
  return updated.length > 0;
}

export async function deletePackage(db: Db, id: number): Promise<void> {
  await db.delete(packagePresets).where(eq(packagePresets.id, id));
}

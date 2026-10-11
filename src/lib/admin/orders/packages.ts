import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { packagePresets, type Db, type PackagePreset } from "@/lib/db";
import type { z } from "zod";
import type { packageSchema } from "./schemas";

export type PackageInput = z.infer<typeof packageSchema>;

export function listPackages(db: Db): Promise<PackagePreset[]> {
  return db
    .select()
    .from(packagePresets)
    .orderBy(desc(packagePresets.isDefault), asc(packagePresets.name));
}

/** Makes `id` the only default. Runs in one transaction so there is never zero-or-two defaults. */
async function makeDefault(db: Db, id: number) {
  await db.transaction(async (tx) => {
    await tx
      .update(packagePresets)
      .set({ isDefault: false })
      .where(eq(packagePresets.isDefault, true));
    await tx.update(packagePresets).set({ isDefault: true }).where(eq(packagePresets.id, id));
  });
}

/** The first preset ever created becomes the default automatically. */
export async function createPackage(db: Db, input: PackageInput): Promise<PackagePreset> {
  const { isDefault, ...values } = input;
  const [created] = await db.insert(packagePresets).values(values).returning();
  const firstOne = (await db.select({ id: packagePresets.id }).from(packagePresets).limit(2)).length === 1;
  if (isDefault || firstOne) {
    await makeDefault(db, created.id);
    return { ...created, isDefault: true };
  }
  return created;
}

/** Returns false when the preset no longer exists. */
export async function updatePackage(db: Db, id: number, input: PackageInput): Promise<boolean> {
  const { isDefault, ...values } = input;
  const updated = await db
    .update(packagePresets)
    .set(values)
    .where(eq(packagePresets.id, id))
    .returning({ id: packagePresets.id });
  if (updated.length === 0) return false;
  if (isDefault) await makeDefault(db, id);
  return true;
}

export async function setDefaultPackage(db: Db, id: number): Promise<boolean> {
  const [found] = await db.select({ id: packagePresets.id }).from(packagePresets).where(eq(packagePresets.id, id));
  if (!found) return false;
  await makeDefault(db, id);
  return true;
}

export async function deletePackage(db: Db, id: number): Promise<void> {
  await db.delete(packagePresets).where(eq(packagePresets.id, id));
}

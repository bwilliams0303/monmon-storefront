import { beforeEach, describe, expect, it, vi } from "vitest";

// A signed-out / non-admin visitor: requireAdmin() throws, as the real one does (notFound / redirect).
const requireAdmin = vi.fn();
vi.mock("@/lib/auth/dal", () => ({ requireAdmin: (...args: unknown[]) => requireAdmin(...args) }));

const getDb = vi.fn(() => {
  throw new Error("The database must not be touched");
});
const getStripe = vi.fn(() => {
  throw new Error("Stripe must not be touched");
});
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/schema")>()),
  getDb: () => getDb(),
}));
vi.mock("@/lib/stripe", () => ({ getStripe: () => getStripe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import * as collectionActions from "./catalog/collection-actions";
import * as imageActions from "./catalog/image-actions";
import * as productActions from "./catalog/product-actions";
import * as variantActions from "./catalog/variant-actions";
import * as discountActions from "./discounts/actions";
import * as reviewActions from "./reviews/actions";

const modules = {
  "catalog/product-actions": productActions,
  "catalog/variant-actions": variantActions,
  "catalog/image-actions": imageActions,
  "catalog/collection-actions": collectionActions,
  "discounts/actions": discountActions,
  "reviews/actions": reviewActions,
};

const allActions = Object.entries(modules).flatMap(([file, mod]) =>
  Object.entries(mod).map(([name, fn]) => ({ file, name, fn: fn as (...args: unknown[]) => Promise<unknown> })),
);

beforeEach(() => {
  requireAdmin.mockReset();
  requireAdmin.mockRejectedValue(new Error("NOT_FOUND"));
  getDb.mockClear();
  getStripe.mockClear();
});

describe("every admin server action requires an admin", () => {
  it("covers all of the action files (guards against an empty list)", () => {
    expect(allActions.length).toBeGreaterThanOrEqual(17);
  });

  it.each(allActions.map((a) => [`${a.file}: ${a.name}`, a] as const))("%s", async (_label, { fn }) => {
    const form = new FormData();
    form.set("productId", "1");
    form.set("variantId", "1");
    form.set("imageId", "1");
    form.set("collectionId", "1");
    form.set("discountId", "1");
    form.set("reviewId", "1");
    // Actions take (previousState, formData); the photo upload takes (formData). Try both shapes.
    await expect(fn({ status: "idle", message: "" }, form)).rejects.toThrow("NOT_FOUND");
    await expect(fn(form)).rejects.toThrow("NOT_FOUND");
    expect(requireAdmin).toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
    expect(getStripe).not.toHaveBeenCalled();
  });
});

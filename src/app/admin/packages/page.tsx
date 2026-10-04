import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/orders/action-form";
import { PackageFields } from "@/components/admin/orders/package-fields";
import {
  deletePackageAction,
  savePackageAction,
  setDefaultPackageAction,
} from "@/lib/admin/orders/actions";
import { listPackages } from "@/lib/admin/orders/packages";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Packages" };

export default async function AdminPackagesPage() {
  await requireAdmin("/admin/packages");
  const presets = await listPackages(getDb());

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-semibold text-neutral-900">Package sizes</h1>
      <p className="mt-2 text-sm text-neutral-700">
        Box sizes you pick from when buying a shipping label. Weight is the packed weight in ounces
        (16 oz = 1 lb). The default is preselected on every order.
      </p>

      <ul className="mt-6 space-y-4">
        {presets.map((preset) => (
          <li key={preset.id} className="rounded-lg border border-neutral-300 p-4">
            <p className="mb-3 font-medium text-neutral-900">
              {preset.name}
              {preset.isDefault ? (
                <span className="ml-2 rounded bg-neutral-900 px-2 py-0.5 text-xs text-white">Default</span>
              ) : null}
            </p>
            <ActionForm action={savePackageAction} label="Save changes" pendingLabel="Saving...">
              <input type="hidden" name="packageId" value={preset.id} />
              <PackageFields preset={preset} />
            </ActionForm>
            <div className="mt-4 flex flex-wrap gap-4">
              {preset.isDefault ? null : (
                <ActionForm
                  action={setDefaultPackageAction}
                  label="Make default"
                  pendingLabel="Saving..."
                >
                  <input type="hidden" name="packageId" value={preset.id} />
                </ActionForm>
              )}
              <ActionForm
                action={deletePackageAction}
                label="Delete"
                pendingLabel="Deleting..."
                variant="danger"
                confirmText={`Delete the package "${preset.name}"?`}
              >
                <input type="hidden" name="packageId" value={preset.id} />
              </ActionForm>
            </div>
          </li>
        ))}
      </ul>

      <section aria-labelledby="add-package" className="mt-8 rounded-lg border border-neutral-300 p-4">
        <h2 id="add-package" className="mb-3 text-lg font-semibold text-neutral-900">
          Add a package size
        </h2>
        <ActionForm action={savePackageAction} label="Add package" pendingLabel="Adding..." variant="primary">
          <PackageFields />
        </ActionForm>
      </section>
    </div>
  );
}

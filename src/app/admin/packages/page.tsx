import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/orders/action-form";
import { PackageFields } from "@/components/admin/orders/package-fields";
import { deletePackageAction, savePackageAction } from "@/lib/admin/orders/actions";
import { listPackages } from "@/lib/admin/orders/packages";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Packages" };

export default async function AdminPackagesPage() {
  await requireAdmin("/admin/packages");
  const presets = await listPackages(getDb());

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="heading-serif text-3xl">Package sizes</h1>
      <p className="mt-2 text-sm text-ink-600">
        Boxes and mailers for shipping. Enter the inside size in inches and the weight in ounces (16 oz = 1
        lb). For each order the site picks the smallest package the items fit (using the folded size and
        weight entered on each product), and works out the label weight as the items + the empty package +
        1 oz. &quot;Holds up to&quot; is an optional weight limit. You can still choose a different package on
        any order.
      </p>

      <ul className="mt-6 space-y-4">
        {presets.map((preset) => (
          <li key={preset.id} className="rounded-lg border border-line p-4">
            <p className="mb-3 font-medium text-ink-900">{preset.name}</p>
            <ActionForm action={savePackageAction} label="Save changes" pendingLabel="Saving...">
              <input type="hidden" name="packageId" value={preset.id} />
              <PackageFields preset={preset} />
            </ActionForm>
            <div className="mt-4 flex flex-wrap gap-4">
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

      <section aria-labelledby="add-package" className="mt-8 rounded-lg border border-line p-4">
        <h2 id="add-package" className="mb-3 text-lg font-semibold text-ink-900">
          Add a package size
        </h2>
        <ActionForm action={savePackageAction} label="Add package" pendingLabel="Adding..." variant="primary">
          <PackageFields />
        </ActionForm>
      </section>
    </div>
  );
}

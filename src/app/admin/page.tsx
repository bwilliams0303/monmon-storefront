import { requireAdmin } from "@/lib/auth/dal";

// Placeholder dashboard: Phase 7 builds the real admin features.
export default async function AdminPage() {
  const admin = await requireAdmin();
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-semibold text-neutral-900">Admin</h1>
      <p className="mt-2 text-neutral-700">Signed in as {admin.email}. Admin tools are coming.</p>
    </div>
  );
}

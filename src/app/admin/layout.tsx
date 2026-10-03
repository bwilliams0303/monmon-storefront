import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/dal";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

// Guards everything under /admin. Layouts do not re-render on client navigation, so
// pages and server actions built in Phase 7 must ALSO call requireAdmin() themselves.
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  await requireAdmin();
  return <div>{children}</div>;
}

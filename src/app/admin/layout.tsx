import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/dal";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

const NAV = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/orders", label: "Orders" },
  { href: "/admin/products", label: "Products" },
  { href: "/admin/collections", label: "Collections" },
  { href: "/admin/discounts", label: "Discounts" },
  { href: "/admin/reviews", label: "Reviews" },
  { href: "/admin/packages", label: "Packages" },
  { href: "/admin/emails", label: "Emails" },
  { href: "/admin/subscribers", label: "Subscribers" },
  { href: "/admin/instagram", label: "Instagram" },
];

// Guards everything under /admin. Layouts do not re-render on client navigation, so
// every admin page and server action must ALSO call requireAdmin() itself.
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  await requireAdmin();
  return (
    <div className="container-page py-10 sm:py-16">
      <nav aria-label="Admin" className="mb-8 border-b border-line pb-3">
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {NAV.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="font-medium text-moss underline-offset-4 hover:underline"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {children}
    </div>
  );
}

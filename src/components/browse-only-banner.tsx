"use client";

import { usePathname } from "next/navigation";
import { SITE_NAME } from "@/lib/site";

/**
 * Site-wide notice while checkout is closed (see isBrowseOnly in src/lib/stage.ts). The layout
 * only renders it when the store is browse-only; it hides itself on the admin pages, which share
 * the root layout.
 */
export function BrowseOnlyBanner() {
  const pathname = usePathname();
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return null;

  return (
    <div
      role="region"
      aria-label="Store notice"
      className="border-b border-line bg-oat px-4 py-3 text-center text-small text-ink-900"
    >
      {SITE_NAME} is opening soon. Browse the shop, but orders aren&apos;t open yet.
    </div>
  );
}

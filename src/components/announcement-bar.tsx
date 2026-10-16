"use client";

import { usePathname } from "next/navigation";

/**
 * The thin Olive bar above the header. While checkout is closed (isBrowseOnly in
 * src/lib/stage.ts) it says the shop is opening soon and points at the join-the-list band;
 * otherwise it carries one quiet line from the layout. Hidden on the admin pages, which share
 * the root layout.
 */
export function AnnouncementBar({ browseOnly, message }: { browseOnly: boolean; message: string }) {
  const pathname = usePathname();
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return null;

  return (
    <div
      role="region"
      aria-label="Store notice"
      className="bg-olive px-4 py-2.5 text-center text-[12px] font-medium uppercase leading-4 tracking-[0.14em] text-warm-white"
    >
      {browseOnly ? (
        <>
          <span>We&apos;re opening soon. Orders aren&apos;t open yet.</span>{" "}
          <a
            href="#join"
            className="ml-1 underline underline-offset-[3px] hover:text-on-olive-muted"
          >
            Join the list for early access
          </a>
        </>
      ) : (
        message
      )}
    </div>
  );
}

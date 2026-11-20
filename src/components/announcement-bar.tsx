"use client";

import { usePathname } from "next/navigation";
import { AnnouncementRotator } from "@/components/announcement-rotator";
import type { Announcement } from "@/lib/announcements";

/**
 * The slim dark-olive banner at the top of the sticky block, above the navbar. It cycles through
 * the messages from announcementMessages (src/lib/announcements.ts), each one a link; while the
 * store is closed that is the single "opening soon" notice. Hidden on the admin pages, which share
 * the root layout.
 */
export function AnnouncementBar({ messages }: { messages: Announcement[] }) {
  const pathname = usePathname();
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return null;

  return (
    <div role="region" aria-label="Store notice" className="bg-olive-night text-warm-white">
      <AnnouncementRotator messages={messages} />
    </div>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { SHOP_LINKS } from "@/lib/nav";

/**
 * The small-screen menu: a <details> disclosure, so it opens without JavaScript. The header
 * lives in the root layout and survives navigation, so close the sheet whenever the path changes.
 */
export function MobileMenu({
  account,
}: {
  account: { href: string; label: string; plain: boolean };
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);

  return (
    <details ref={ref} className="group md:hidden">
      <summary className="-ml-2 cursor-pointer list-none px-2 py-3 text-[15px] text-moss [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">Menu</span>
        <span className="hidden group-open:inline">Close</span>
      </summary>
      <nav
        aria-label="Menu"
        className="absolute inset-x-0 top-full z-20 border-t border-line bg-oat px-6 pb-14 pt-10"
      >
        <ul className="space-y-5">
          {SHOP_LINKS.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className="heading-serif block text-h3">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
        <ul className="mt-10 space-y-3 text-body">
          <li>
            <Link href="/about" className="block py-1 text-moss">
              About
            </Link>
          </li>
          <li>
            {account.plain ? (
              <a href={account.href} className="block py-1 text-moss">
                {account.label}
              </a>
            ) : (
              <Link href={account.href} className="block py-1 text-moss">
                {account.label}
              </Link>
            )}
          </li>
        </ul>
      </nav>
    </details>
  );
}

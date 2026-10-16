"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { CloseIcon, MenuIcon } from "@/components/icons";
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
    <details ref={ref} className="group lg:hidden">
      <summary className="-ml-2.5 flex h-11 w-11 cursor-pointer list-none items-center justify-center text-moss [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">
          <MenuIcon />
          <span className="sr-only">Menu</span>
        </span>
        <span className="hidden group-open:inline">
          <CloseIcon />
          <span className="sr-only">Close menu</span>
        </span>
      </summary>
      <nav
        aria-label="Menu"
        className="absolute inset-x-0 top-full z-20 border-b border-line bg-linen px-6 pb-12 pt-8"
      >
        <ul className="space-y-4">
          {SHOP_LINKS.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className="heading-serif block text-h3">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
        <ul className="mt-10 space-y-2 border-t border-line pt-6">
          <li>
            <Link href="/about" className="nav-caps block py-2 text-moss">
              Our story
            </Link>
          </li>
          <li>
            {account.plain ? (
              <a href={account.href} className="nav-caps block py-2 text-moss">
                {account.label}
              </a>
            ) : (
              <Link href={account.href} className="nav-caps block py-2 text-moss">
                {account.label}
              </Link>
            )}
          </li>
        </ul>
      </nav>
    </details>
  );
}

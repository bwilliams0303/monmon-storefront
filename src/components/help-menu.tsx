"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { useDismissable } from "@/components/use-dismissable";
import { HELP_LINKS } from "@/lib/help";

/**
 * The header's "Help" dropdown (desktop). A button that says whether its panel is open
 * (aria-expanded) and which panel it controls. Escape closes it and returns focus to the button;
 * a click outside, a focus move outside, or navigating to another page closes it too.
 */
export function HelpMenu({ className }: { className: string }) {
  const pathname = usePathname();
  // The path the menu was opened on: navigating elsewhere closes it, with no effect needed.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const open = openedAt === pathname;
  const wrapper = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => setOpenedAt(null), []);
  const dismissable = useDismissable({ open, onClose: close, wrapper, toggle });

  return (
    <div ref={wrapper} className="relative" {...dismissable}>
      <button
        ref={toggle}
        type="button"
        aria-expanded={open}
        aria-controls="help-menu"
        onClick={() => setOpenedAt(open ? null : pathname)}
        className={className}
      >
        Help
      </button>
      <ul
        id="help-menu"
        hidden={!open}
        className="absolute left-1/2 top-full z-20 mt-1 max-h-[calc(100svh-var(--top-bars-height,0px))] w-48 overflow-y-auto overscroll-contain -translate-x-1/2 space-y-0.5 border border-line bg-linen px-5 py-3"
      >
        {HELP_LINKS.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              className="inline-flex min-h-11 items-center text-small text-moss underline-offset-4 hover:text-olive hover:underline"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

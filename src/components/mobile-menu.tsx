"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CloseIcon, MenuIcon } from "@/components/icons";
import { HELP_LINKS } from "@/lib/help";
import { GIFT_GUIDE_LINK, SHOP_LINKS } from "@/lib/nav";

const FOCUSABLE = "a[href], button:not([disabled])";

/**
 * The small-screen menu: a button that opens a panel of links under the header. The header is
 * pinned, so the panel is too; it is capped to the room under the bars and scrolls by itself.
 *
 * Keyboard and screen readers: the button says whether the menu is open (aria-expanded) and
 * which panel it controls. Opening moves focus to the first link; Escape closes the menu and
 * puts focus back on the button; Tab and Shift+Tab stay inside the button and the links; and
 * everything else on the page is made inert while the menu is open, so it can't be reached by
 * keyboard or screen reader. The header lives in the root layout and survives navigation, so the
 * menu also closes whenever the path changes or the window grows to the desktop layout.
 */
export function MobileMenu({
  account,
}: {
  account: { href: string; label: string; plain: boolean };
}) {
  // The path the menu was opened on: navigating elsewhere closes it, with no effect needed.
  const pathname = usePathname();
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const open = openedAt === pathname;
  const setOpen = useCallback((next: boolean) => setOpenedAt(next ? pathname : null), [pathname]);
  const wrapper = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  const close = useCallback(
    (returnFocus: boolean) => {
      setOpen(false);
      if (returnFocus) toggle.current?.focus();
    },
    [setOpen],
  );

  useEffect(() => {
    if (!open) return;

    // Make the rest of the page inert (not the header, which holds the menu).
    const header = wrapper.current?.closest("header");
    const inerted: Element[] = [];
    for (const child of Array.from(document.body.children)) {
      if (child === header || (header && child.contains(header))) continue;
      // Next's route announcer must keep working.
      if (child.tagName.startsWith("NEXT-") || child.tagName === "SCRIPT") continue;
      child.setAttribute("inert", "");
      inerted.push(child);
    }

    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    const desktop = window.matchMedia("(min-width: 1024px)");
    const onDesktop = () => {
      if (desktop.matches) setOpen(false);
    };
    desktop.addEventListener("change", onDesktop);

    return () => {
      for (const child of inerted) child.removeAttribute("inert");
      desktop.removeEventListener("change", onDesktop);
    };
  }, [open, setOpen]);

  function onKeyDown(event: React.KeyboardEvent) {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key !== "Tab") return;
    // Keep Tab inside the menu: the button, then the links, then back to the button.
    const items = [toggle.current, ...Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  const link = () => close(false);

  return (
    <div ref={wrapper} className="lg:hidden" onKeyDown={onKeyDown}>
      <button
        ref={toggle}
        type="button"
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => setOpen(!open)}
        className="focus-night -ml-2.5 flex h-11 w-11 items-center justify-center text-warm-white hover:text-on-olive-muted"
      >
        {open ? <CloseIcon /> : <MenuIcon />}
        <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
      </button>
      <nav
        ref={panel}
        id="mobile-menu"
        aria-label="Menu"
        hidden={!open}
        className="absolute inset-x-0 top-full z-20 max-h-[calc(100svh-var(--top-bars-height,0px))] overflow-y-auto overscroll-contain border-b border-line bg-linen px-6 pb-12 pt-8"
      >
        <ul className="space-y-1">
          <li>
            <Link href={GIFT_GUIDE_LINK.href} onClick={link} className="heading-serif flex min-h-11 items-center text-h3 text-christmas-red">
              {GIFT_GUIDE_LINK.label}
            </Link>
          </li>
          {SHOP_LINKS.map((item) => (
            <li key={item.href}>
              <Link href={item.href} onClick={link} className="heading-serif flex min-h-11 items-center text-h3">
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="mt-10 border-t border-line pt-6">
          <p className="label-caps">Help</p>
          <ul className="mt-2">
            {HELP_LINKS.map((item) => (
              <li key={item.href}>
                <Link href={item.href} onClick={link} className="nav-caps flex min-h-11 items-center text-moss">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <ul className="mt-4 border-t border-line pt-6">
          <li>
            <Link href="/about" onClick={link} className="nav-caps flex min-h-11 items-center text-moss">
              Our story
            </Link>
          </li>
          <li>
            {account.plain ? (
              <a href={account.href} className="nav-caps flex min-h-11 items-center text-moss">
                {account.label}
              </a>
            ) : (
              <Link href={account.href} onClick={link} className="nav-caps flex min-h-11 items-center text-moss">
                {account.label}
              </Link>
            )}
          </li>
        </ul>
      </nav>
    </div>
  );
}

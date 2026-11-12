"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Keeps the announcement bar, the account-offer banner and the site header (navbar) pinned to the
 * top while the page scrolls. Their combined height changes (the offer banner comes and goes, text
 * wraps on phones, the header is slimmer on large screens), so it is published as
 * `--top-bars-height` on <html>: globals.css uses it for scroll-padding-top, the header's menu
 * panels use it to cap their height, and other sticky panels add it to their `top`.
 *
 * z-30 makes this a stacking context above page content. Native modal dialogs (welcome popup, size
 * guide) sit in the browser's top layer and still cover it.
 */
export function StickyTopBars({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bars = ref.current;
    if (!bars) return;
    const root = document.documentElement;
    const update = () => {
      const height = bars.offsetHeight;
      root.style.setProperty("--top-bars-height", `${height}px`);
      // The browser jumps to a #hash (e.g. /details#fabric) before the offer banner shows. If the
      // bars then grow over the target, jump again so it lands below them.
      let id = "";
      try {
        id = decodeURIComponent(location.hash.slice(1));
      } catch {
        // A malformed #hash (e.g. "#%E0%A4%A") has no target; leave the page where it is.
      }
      const target = id ? document.getElementById(id) : null;
      const top = target?.getBoundingClientRect().top;
      if (target && top !== undefined && top >= 0 && top < height - 1) target.scrollIntoView();
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(bars);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--top-bars-height");
    };
  }, []);

  return (
    <div ref={ref} className="sticky top-0 z-30">
      {children}
    </div>
  );
}

"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Keeps the announcement bar and the account-offer banner pinned to the top while the page
 * scrolls (the header scrolls away under them). Their combined height changes (the offer banner
 * comes and goes, text wraps on phones), so it is published as `--top-bars-height` on <html>:
 * globals.css uses it for scroll-padding-top, and other sticky panels add it to their `top`.
 */
export function StickyTopBars({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bars = ref.current;
    if (!bars) return;
    const root = document.documentElement;
    const update = () => root.style.setProperty("--top-bars-height", `${bars.offsetHeight}px`);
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

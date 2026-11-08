"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A row that scrolls sideways on narrow screens. While it really overflows, it becomes a named,
 * focusable region so keyboard users can scroll it with the arrow keys; when everything fits
 * (desktop) it is a plain div, so there is no empty Tab stop.
 */
export function ScrollRegion({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Fires once when observing starts, then on every resize.
    const observer = new ResizeObserver(() => setScrollable(el.scrollWidth > el.clientWidth + 1));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={className}
      role={scrollable ? "region" : undefined}
      aria-label={scrollable ? label : undefined}
      tabIndex={scrollable ? 0 : undefined}
    >
      {children}
    </div>
  );
}

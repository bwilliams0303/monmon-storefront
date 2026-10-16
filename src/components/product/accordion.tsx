import type { ReactNode } from "react";

/** A quiet, hairline-separated disclosure. Stack several inside a `border-t border-line` wrapper. */
export function Accordion({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details open={defaultOpen} className="group border-b border-line">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="nav-caps text-olive">{title}</span>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          aria-hidden="true"
          focusable="false"
          className="shrink-0 text-sage"
        >
          <path d="M4 12h16" />
          <path d="M12 4v16" className="group-open:hidden" />
        </svg>
      </summary>
      <div className="pb-6 text-body text-moss">{children}</div>
    </details>
  );
}

import Link from "next/link";

/** "Home / Women": a quiet trail above a listing page's heading. The last item is the current page. */
export function Breadcrumbs({
  items,
  tone = "light",
}: {
  items: { href?: string; label: string }[];
  /** "dark" on an Olive band: On-Olive Muted text, Lemon focus ring. */
  tone?: "light" | "dark";
}) {
  const dark = tone === "dark";
  return (
    <nav aria-label="Breadcrumb" className={`text-label tracking-[0.08em] ${dark ? "text-on-olive-muted" : "text-stone"}`}>
      <ol className="flex flex-wrap gap-x-2">
        {items.map((item, i) => (
          <li key={item.label} className="flex gap-x-2">
            {i > 0 ? <span aria-hidden="true">/</span> : null}
            {item.href && i < items.length - 1 ? (
              <Link href={item.href} className={`underline underline-offset-[3px] ${dark ? "focus-night hover:text-on-olive" : "hover:text-olive"}`}>
                {item.label}
              </Link>
            ) : (
              <span aria-current={i === items.length - 1 ? "page" : undefined}>{item.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

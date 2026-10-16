import Link from "next/link";

/**
 * A "Size" or "Sort" control: a native <details> that lists links. It works without JavaScript;
 * choosing an option loads the page with that option in the URL.
 */
export function MenuDisclosure({
  label,
  options,
}: {
  /** Shown on the button, e.g. "Sort: Featured". */
  label: string;
  options: { label: string; href: string; current: boolean }[];
}) {
  return (
    <details className="group relative">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-[13px] text-moss hover:text-olive [&::-webkit-details-marker]:hidden">
        {label}
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
          className="group-open:rotate-180"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      <ul className="absolute right-0 top-full z-10 mt-1 max-h-72 min-w-48 overflow-y-auto border border-line-strong bg-warm-white py-2">
        {options.map((option) => (
          <li key={option.label}>
            <Link
              href={option.href}
              aria-current={option.current ? "true" : undefined}
              className="flex min-h-11 items-center px-4 text-[13px] text-moss hover:bg-linen aria-[current=true]:font-medium aria-[current=true]:text-olive"
            >
              {option.label}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

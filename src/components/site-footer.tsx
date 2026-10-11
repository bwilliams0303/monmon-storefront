import Link from "next/link";
import { LemonMark } from "@/components/brand/lemon-mark";
import { SITE_NAME } from "@/lib/site";

const linkClass =
  "rounded text-sm text-ink-600 hover:text-sage-700 hover:underline";

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line bg-cream-200">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-12 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-3">
          <LemonMark size={36} />
          <p className="heading-serif text-lg">Made for slow mornings and soft nights.</p>
        </div>
        <nav aria-label="Policies">
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            <li>
              <Link href="/policies/shipping" className={linkClass}>
                Shipping
              </Link>
            </li>
            <li>
              <Link href="/policies/returns" className={linkClass}>
                Returns
              </Link>
            </li>
            <li>
              <Link href="/policies/privacy" className={linkClass}>
                Privacy
              </Link>
            </li>
            <li>
              <Link href="/policies/terms" className={linkClass}>
                Terms
              </Link>
            </li>
          </ul>
        </nav>
        <p className="text-sm text-ink-600">
          &copy; {new Date().getFullYear()} {SITE_NAME}
        </p>
      </div>
    </footer>
  );
}

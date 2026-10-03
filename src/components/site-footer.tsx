import Link from "next/link";
import { SITE_NAME } from "@/lib/site";

const linkClass =
  "rounded text-sm text-neutral-700 hover:text-neutral-900 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-neutral-200 bg-neutral-50">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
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
        <p className="text-sm text-neutral-600">
          &copy; {new Date().getFullYear()} {SITE_NAME}
        </p>
      </div>
    </footer>
  );
}

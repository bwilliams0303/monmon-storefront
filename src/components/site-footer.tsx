import Link from "next/link";
import { LemonMark } from "@/components/brand/lemon-mark";
import { SITE_NAME } from "@/lib/site";

const LINKS = [
  { href: "/collections/all", label: "Shop all" },
  { href: "/about", label: "About" },
  { href: "/policies/shipping", label: "Shipping" },
  { href: "/policies/returns", label: "Returns" },
  { href: "/policies/privacy", label: "Privacy" },
  { href: "/policies/terms", label: "Terms" },
] as const;

/**
 * The end of the day: an Oat panel, everything centred, the lemon (with its crescent moon)
 * rising over the tagline. This is the chrome's only lemon.
 */
export function SiteFooter() {
  return (
    <footer className="mt-24 bg-oat px-4 py-20 text-center sm:mt-32 sm:px-6 sm:py-24">
      <div className="mx-auto flex max-w-3xl flex-col items-center">
        <LemonMark size={48} />
        <p className="heading-serif mt-8 text-h3">
          Made for slow mornings <br className="sm:hidden" />
          and soft nights.
        </p>
        <nav aria-label="Footer" className="mt-14 w-full">
          <ul className="mx-auto grid max-w-xs grid-cols-2 text-small sm:flex sm:max-w-none sm:flex-wrap sm:justify-center sm:gap-x-10">
            {LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="inline-flex min-h-11 items-center text-moss underline-offset-4 hover:text-olive hover:underline"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <p className="mt-10 text-label text-stone">
          <span className="block sm:inline">A family business in Orem, Utah.</span>{" "}
          <span className="mt-1 block sm:mt-0 sm:ml-2 sm:inline">
            &copy; {new Date().getFullYear()} {SITE_NAME}
          </span>
        </p>
      </div>
    </footer>
  );
}

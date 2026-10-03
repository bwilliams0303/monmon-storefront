import Link from "next/link";
import { hasSessionCookie } from "@/lib/auth/dal";
import { cartItemCount } from "@/lib/cart/cookie";
import { readCart } from "@/lib/cart/store";
import { getCollections } from "@/lib/catalog/queries";
import { SITE_NAME } from "@/lib/site";

const linkClass =
  "rounded px-1 py-1 text-sm text-neutral-700 hover:text-neutral-900 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

export async function SiteHeader() {
  const [collections, cart, signedIn] = await Promise.all([
    getCollections(),
    readCart(),
    hasSessionCookie(),
  ]);
  const cartCount = cartItemCount(cart);

  return (
    <header className="border-b border-neutral-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <Link
          href="/"
          className="rounded text-xl font-semibold tracking-tight text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
        >
          {SITE_NAME}
        </Link>
        <nav aria-label="Main" className="order-last w-full sm:order-none sm:w-auto">
          <ul className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <li>
              <Link href="/collections/all" className={linkClass}>
                Shop
              </Link>
            </li>
            {collections.map((collection) => (
              <li key={collection.id}>
                <Link href={`/collections/${collection.slug}`} className={linkClass}>
                  {collection.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Account and cart">
          <ul className="flex items-center gap-5">
            <li>
              {signedIn ? (
                <Link href="/account" className={linkClass}>
                  Account
                </Link>
              ) : (
                // A plain link: /auth/login is the sign-in entry page, which can redirect on to
                // /auth/login/start (off-site), so it must not be prefetched.
                <a href="/auth/login" className={linkClass}>
                  Sign in
                </a>
              )}
            </li>
            <li>
              <Link href="/cart" className={linkClass}>
                Cart
                {cartCount > 0 ? (
                  <>
                    {" "}
                    <span aria-hidden="true">({cartCount})</span>
                    <span className="sr-only">, {cartCount} items</span>
                  </>
                ) : null}
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}

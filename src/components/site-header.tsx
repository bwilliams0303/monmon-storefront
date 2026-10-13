import Link from "next/link";
import { hasSessionCookie } from "@/lib/auth/dal";
import { cartItemCount } from "@/lib/cart/cookie";
import { readCart } from "@/lib/cart/store";
import { Logo } from "@/components/brand/logo";
import { MobileMenu } from "@/components/mobile-menu";
import { SHOP_LINKS } from "@/lib/nav";

const linkClass = "py-2 text-[15px] text-moss hover:text-olive hover:underline underline-offset-4";

export async function SiteHeader() {
  const [cart, signedIn] = await Promise.all([readCart(), hasSessionCookie()]);
  const cartCount = cartItemCount(cart);

  // A plain <a>: /auth/login is the sign-in entry page, which can redirect on to
  // /auth/login/start (off-site), so it must not be prefetched.
  const account = signedIn
    ? { href: "/account", label: "Account", plain: false }
    : { href: "/auth/login", label: "Sign in", plain: true };

  return (
    <header className="relative bg-cream">
      <div className="mx-auto grid h-16 max-w-6xl grid-cols-[1fr_auto_1fr] items-center px-4 sm:h-[88px] sm:px-6">
        <div className="justify-self-start">
          <MobileMenu account={account} />
          <nav aria-label="Shop" className="hidden md:block">
            <ul className="flex items-center gap-8">
              {SHOP_LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className={linkClass}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <Link href="/" aria-label="Mon Mon, home" className="justify-self-center pt-2.5">
          <Logo />
        </Link>

        <nav aria-label="Account and cart" className="justify-self-end">
          <ul className="flex items-center gap-8">
            <li className="hidden md:block">
              <Link href="/about" className={linkClass}>
                About
              </Link>
            </li>
            <li className="hidden md:block">
              {account.plain ? (
                <a href={account.href} className={linkClass}>
                  {account.label}
                </a>
              ) : (
                <Link href={account.href} className={linkClass}>
                  {account.label}
                </Link>
              )}
            </li>
            <li>
              <Link href="/cart" className={linkClass}>
                Cart
                {cartCount > 0 ? (
                  <>
                    <span aria-hidden="true" className="ml-1.5 text-stone">
                      {cartCount}
                    </span>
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

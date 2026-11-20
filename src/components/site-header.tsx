import Link from "next/link";
import { hasSessionCookie } from "@/lib/auth/dal";
import { cartItemCount } from "@/lib/cart/cookie";
import { readCart } from "@/lib/cart/store";
import { Logo } from "@/components/brand/logo";
import { AccountIcon, BagIcon, SearchIcon } from "@/components/icons";
import { HelpMenu } from "@/components/help-menu";
import { MobileMenu } from "@/components/mobile-menu";
import { GIFT_GUIDE_LINK, SHOP_LINKS } from "@/lib/nav";

const navLinkBase = "nav-caps inline-block whitespace-nowrap py-2 underline-offset-[6px] hover:underline";
// The navbar is dark olive-night: Warm White links, with the Lemon ring for keyboard focus.
const navLink = `${navLinkBase} focus-night text-warm-white hover:text-on-olive-muted`;
// The temporary holiday link, in Lemon on the dark navbar (it stays Christmas Red in the light phone menu panel).
const giftLink = `${navLinkBase} focus-night text-lemon`;
const iconLink =
  "focus-night relative inline-flex h-11 w-11 items-center justify-center text-warm-white hover:text-on-olive-muted";

/**
 * Dark olive-night bar under the rotating banner, pinned with it (see sticky-top-bars.tsx) so it
 * follows the visitor down the page; its fill is opaque so nothing shows through. The menus that
 * open from it (Help, the phone menu) stay on light panels. Top row: the MON MON wordmark centred, with search, account and
 * cart icons on the right. Large screens get the shop links in a row of their own under it, because
 * eight links (Gift Guide included) are wider than the space beside a centred wordmark at any screen
 * width, so they would overlap it or push it off-centre. Phones and tablets get a menu button instead.
 * The top row is 64px on phones, 84px on tablets and 64px again on large screens, where the links
 * row is added, to keep the pinned stack (banner + header) near 108px on phones and 136px on large screens.
 */
export async function SiteHeader() {
  const [cart, signedIn] = await Promise.all([readCart(), hasSessionCookie()]);
  const cartCount = cartItemCount(cart);

  // A plain <a>: /auth/login is the sign-in entry page, which can redirect on to
  // /auth/login/start (off-site), so it must not be prefetched.
  const account = signedIn
    ? { href: "/account", label: "Account", plain: false }
    : { href: "/auth/login", label: "Sign in", plain: true };

  return (
    <header className="relative border-b border-on-olive-line/30 bg-olive-night">
      <div className="container-page grid h-16 grid-cols-[1fr_auto_1fr] items-center sm:h-21 lg:h-16">
        <div className="justify-self-start">
          <MobileMenu account={account} />
        </div>

        <Link href="/" aria-label="Mon Mon, home" className="justify-self-center pt-2.5">
          <Logo />
        </Link>

        <nav aria-label="Account and cart" className="justify-self-end">
          <ul className="-mr-2.5 flex items-center gap-0.5 sm:gap-1.5">
            <li>
              <Link href="/search" className={iconLink}>
                <SearchIcon />
                <span className="sr-only">Search</span>
              </Link>
            </li>
            <li className="hidden sm:block">
              {account.plain ? (
                <a href={account.href} className={iconLink}>
                  <AccountIcon />
                  <span className="sr-only">{account.label}</span>
                </a>
              ) : (
                <Link href={account.href} className={iconLink}>
                  <AccountIcon />
                  <span className="sr-only">{account.label}</span>
                </Link>
              )}
            </li>
            <li>
              <Link href="/cart" className={iconLink}>
                <BagIcon />
                <span className="sr-only">
                  Cart{cartCount > 0 ? `, ${cartCount} ${cartCount === 1 ? "item" : "items"}` : ""}
                </span>
                {cartCount > 0 ? (
                  <span
                    aria-hidden="true"
                    className="absolute right-0.5 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-lemon px-1 text-[11px] font-medium leading-none text-moss"
                  >
                    {cartCount}
                  </span>
                ) : null}
              </Link>
            </li>
          </ul>
        </nav>
      </div>
      <nav aria-label="Shop" className="hidden border-t border-on-olive-line/30 lg:block">
        <ul className="container-page flex items-center justify-center gap-x-7">
          <li>
            <Link href={GIFT_GUIDE_LINK.href} className={giftLink}>
              {GIFT_GUIDE_LINK.label}
            </Link>
          </li>
          {SHOP_LINKS.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className={navLink}>
                {link.label}
              </Link>
            </li>
          ))}
          <li>
            <HelpMenu className={navLink} />
          </li>
        </ul>
      </nav>
    </header>
  );
}

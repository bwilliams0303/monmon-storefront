import type { Metadata } from "next";
import { Cormorant_Garamond, Jost } from "next/font/google";
import { AnnouncementBar } from "@/components/announcement-bar";
import { JoinList } from "@/components/join-list";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { StickyTopBars } from "@/components/sticky-top-bars";
import { WelcomeOffer } from "@/components/welcome-offer";
import { formatPrice } from "@/lib/catalog/format";
import { SITE_DESCRIPTION, SITE_NAME, siteUrl } from "@/lib/site";
import { STORE_CONFIG } from "@/lib/store-config";
import { isIndexable, isStoreClosed } from "@/lib/stage";
import "./globals.css";

// The header reads collections from the database and stock must be fresh, so
// render per request (also keeps `next build` from needing DATABASE_URL).
export const dynamic = "force-dynamic";

// Brand fonts (docs/brand/USAGE.md): two fonts, no italics. Jost Regular (400) is everything
// readable: body, prices, buttons, navigation, small capitals. 500 is loaded only for the odd word
// of emphasis (<strong>, form errors). Cormorant Garamond is headings (500) and the wordmark
// (600). Exposed to Tailwind as font-sans and font-display through globals.css.
const jost = Jost({
  variable: "--font-jost",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});
const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin"],
  weight: ["500", "600"],
  display: "swap",
});

// Read per request (the layout is dynamic) so APP_STAGE is the deployed value, not the build's.
// Every stage but production is kept out of search engines; robots.ts does the same for crawlers.
export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(siteUrl()),
    title: { default: SITE_NAME, template: `%s | ${SITE_NAME}` },
    description: SITE_DESCRIPTION,
    openGraph: { siteName: SITE_NAME, type: "website" },
    ...(isIndexable() ? {} : { robots: { index: false, follow: false } }),
  };
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${jost.variable} ${cormorant.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-warm-white focus:px-3 focus:py-2 focus:text-moss focus:outline-2 focus:outline-olive"
        >
          Skip to content
        </a>
        <StickyTopBars>
          <AnnouncementBar
            storeClosed={isStoreClosed()}
            message={`Free standard shipping on orders of ${formatPrice(STORE_CONFIG.freeShippingThresholdCents).replace(/\.00$/, "")} or more`}
          />
          {/* Signed-out visitors only: the account offer popup, then a slim banner here once it is closed. */}
          <WelcomeOffer />
          {/* Pinned with the bars above, so the navbar follows the visitor down the page. */}
          <SiteHeader />
        </StickyTopBars>
        {/* Full width: each page sets its own width with .container-page, so sections can run edge to edge. */}
        <main id="main" tabIndex={-1} className="w-full flex-1 focus:outline-none">
          {children}
        </main>
        <JoinList />
        <SiteFooter />
      </body>
    </html>
  );
}

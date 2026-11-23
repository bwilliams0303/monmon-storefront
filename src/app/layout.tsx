import type { Metadata } from "next";
import localFont from "next/font/local";
import { AnnouncementBar } from "@/components/announcement-bar";
import { GoogleTag } from "@/components/google-tag";
import { JoinList } from "@/components/join-list";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { SitePopup } from "@/components/site-popup";
import { StickyTopBars } from "@/components/sticky-top-bars";
import { announcementMessages } from "@/lib/announcements";
import { hasSessionCookie } from "@/lib/auth/dal";
import { SITE_DESCRIPTION, SITE_NAME, siteUrl } from "@/lib/site";
import { isIndexable, isStoreClosed } from "@/lib/stage";
import "./globals.css";
import { DEFAULT_SHARE_IMAGES } from "@/lib/share-image";

// The header reads the cart and session cookies and stock must be fresh, so
// render per request (also keeps `next build` from needing DATABASE_URL).
export const dynamic = "force-dynamic";

// Brand fonts (docs/brand/USAGE.md): two fonts, no italics. Jost Regular (400) is everything
// readable: body, prices, buttons, navigation, small capitals. 500 is loaded only for the odd word
// of emphasis (<strong>, form errors). Cormorant Garamond is headings (500) and the wordmark
// (600). Exposed to Tailwind as font-sans and font-display through globals.css.
// Self-hosted from ./fonts (Google Fonts' latin variable files, SIL Open Font License, see the OFL
// files there) rather than next/font/google: that one downloads the fonts during `next build`, and
// Turbopack intermittently failed to parse Google's reply, breaking CI and deploy builds.
const jost = localFont({
  src: "./fonts/jost-latin.woff2",
  variable: "--font-jost",
  weight: "400 500",
  display: "swap",
  adjustFontFallback: "Arial",
});
const cormorant = localFont({
  src: "./fonts/cormorant-garamond-latin.woff2",
  variable: "--font-cormorant",
  weight: "500 600",
  display: "swap",
  adjustFontFallback: "Times New Roman",
});

// Read per request (the layout is dynamic) so APP_STAGE is the deployed value, not the build's.
// Every stage but production is kept out of search engines; robots.ts does the same for crawlers.
export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(siteUrl()),
    title: { default: SITE_NAME, template: `%s | ${SITE_NAME}` },
    description: SITE_DESCRIPTION,
    openGraph: { siteName: SITE_NAME, type: "website", ...DEFAULT_SHARE_IMAGES },
    ...(isIndexable() ? {} : { robots: { index: false, follow: false } }),
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const signedIn = await hasSessionCookie();
  return (
    <html
      lang="en"
      className={`${jost.variable} ${cormorant.variable} h-full antialiased`}
    >
      <head>
        <GoogleTag />
      </head>
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-warm-white focus:px-3 focus:py-2 focus:text-moss focus:outline-2 focus:outline-olive"
        >
          Skip to content
        </a>
        <StickyTopBars>
          <AnnouncementBar
            messages={announcementMessages({ now: new Date(), signedIn, storeClosed: isStoreClosed() })}
          />
          {/* Pinned with the banner above, so the navbar follows the visitor down the page. */}
          <SiteHeader />
        </StickyTopBars>
        {/* The one popup: the Black Friday sale for everyone while it runs, otherwise the account offer for signed-out visitors. */}
        <SitePopup />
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

import type { Metadata } from "next";
import { Cormorant_Garamond, Jost } from "next/font/google";
import { BrowseOnlyBanner } from "@/components/browse-only-banner";
import { PrelaunchFooter, PrelaunchShell } from "@/components/prelaunch/shell";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { SITE_DESCRIPTION, SITE_NAME, siteUrl } from "@/lib/site";
import { isBrowseOnly, isIndexable, isPrelaunch } from "@/lib/stage";
import "./globals.css";

// The header reads collections from the database and stock must be fresh, so
// render per request (also keeps `next build` from needing DATABASE_URL).
export const dynamic = "force-dynamic";

// Brand fonts (docs/brand/README.md): two fonts, no italics. Jost is everything readable (body,
// prices, buttons, captions); Cormorant Garamond is headings (500) and the wordmark (600).
// Exposed to Tailwind as font-sans and font-display through the variables mapped in globals.css.
const jost = Jost({ variable: "--font-jost", subsets: ["latin"], weight: "400", display: "swap" });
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
  // Prelaunch mode (PRELAUNCH=true, production only): no banner, header or footer of the shop. The
  // site header reads the database; the signup page must not need one to render.
  const prelaunch = isPrelaunch();
  return (
    <html
      lang="en"
      className={`${jost.variable} ${cormorant.variable} h-full antialiased`}
    >
      <body
        className="flex min-h-full flex-col"
        style={prelaunch ? { background: "var(--color-warm-white)" } : undefined}
      >
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:bg-cream focus:px-3 focus:py-2 focus:text-moss focus:outline-2 focus:outline-olive"
        >
          Skip to content
        </a>
        {prelaunch ? (
          <>
            <PrelaunchShell>{children}</PrelaunchShell>
            <PrelaunchFooter />
          </>
        ) : (
          <>
            {isBrowseOnly() ? <BrowseOnlyBanner /> : null}
            <SiteHeader />
            <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 focus:outline-none sm:px-6 sm:py-16">
              {children}
            </main>
            <SiteFooter />
          </>
        )}
      </body>
    </html>
  );
}

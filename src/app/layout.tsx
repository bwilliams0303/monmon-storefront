import type { Metadata } from "next";
import { Cormorant_Garamond, Karla, Libre_Caslon_Text } from "next/font/google";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { SITE_DESCRIPTION, SITE_NAME, siteUrl } from "@/lib/site";
import "./globals.css";

// The header reads collections from the database and stock must be fresh, so
// render per request (also keeps `next build` from needing DATABASE_URL).
export const dynamic = "force-dynamic";

// Brand fonts (docs/brand/README.md). Karla is body text, Libre Caslon Text is headlines and
// taglines, Cormorant Garamond is only for the MON MON wordmark. Exposed to Tailwind as
// font-sans, font-serif and font-display through the variables mapped in globals.css.
const karla = Karla({ variable: "--font-karla", subsets: ["latin"], display: "swap" });
const caslon = Libre_Caslon_Text({
  variable: "--font-caslon",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  display: "swap",
});
const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin"],
  weight: "600",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: SITE_NAME, template: `%s | ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  openGraph: { siteName: SITE_NAME, type: "website" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${karla.variable} ${caslon.variable} ${cormorant.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:rounded focus:bg-cream-100 focus:px-3 focus:py-2 focus:text-ink-900 focus:outline-2 focus:outline-sage-700"
        >
          Skip to content
        </a>
        <SiteHeader />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 focus:outline-none sm:px-6">
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}

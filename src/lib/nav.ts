import { AUDIENCES } from "@/lib/catalog/shop";
import { HELP_LINKS } from "@/lib/help";

/**
 * TEMPORARY holiday link, shown first in the header and at the top of the phone menu, in Christmas
 * Red. It opens the shop with the Pine & Ornament print filter on (see parseListingParams). Delete
 * this constant and its two uses (site-header.tsx, mobile-menu.tsx) after the holidays. Keep the
 * `christmas-red` token: sale prices use it too (price.tsx).
 */
export const GIFT_GUIDE_LINK = {
  href: "/collections/all?print=pine-and-ornament",
  label: "Gift Guide - 15% Off",
} as const;

/** The header's shop links, in this order. Each audience is a collection managed at /admin/collections. */
export const SHOP_LINKS = [
  { href: "/collections/all", label: "Shop all" },
  ...AUDIENCES.map((a) => ({ href: `/collections/${a.slug}`, label: a.label })),
] as const;

/** The footer's link columns. */
export const FOOTER_COLUMNS = [
  { title: "Shop", links: SHOP_LINKS },
  { title: "Help", links: HELP_LINKS },
  {
    title: "Mon Mon",
    links: [
      { href: "/about", label: "Our story" },
      { href: "/details", label: "In the details" },
      { href: "/policies/privacy", label: "Privacy" },
      { href: "/policies/cookies", label: "Cookies" },
      { href: "/policies/terms", label: "Terms" },
      { href: "/policies/accessibility", label: "Accessibility" },
    ],
  },
] as const;

import { AUDIENCES } from "@/lib/catalog/shop";
import { CONTACT_PATH } from "@/lib/site";

/** The header's shop links, in this order. Each audience is a collection managed at /admin/collections. */
export const SHOP_LINKS = [
  { href: "/collections/all", label: "Shop all" },
  ...AUDIENCES.map((a) => ({ href: `/collections/${a.slug}`, label: a.label })),
] as const;

/** The footer's link columns. */
export const FOOTER_COLUMNS = [
  { title: "Shop", links: SHOP_LINKS },
  {
    title: "Help",
    links: [
      { href: CONTACT_PATH, label: "Contact us" },
      { href: "/policies/shipping", label: "Shipping" },
      { href: "/policies/returns", label: "Returns & refunds" },
    ],
  },
  {
    title: "Mon Mon",
    links: [
      { href: "/about", label: "Our story" },
      { href: "/policies/privacy", label: "Privacy" },
      { href: "/policies/cookies", label: "Cookies" },
      { href: "/policies/terms", label: "Terms" },
      { href: "/policies/accessibility", label: "Accessibility" },
    ],
  },
] as const;

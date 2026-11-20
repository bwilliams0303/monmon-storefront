import { CONTACT_PATH } from "@/lib/site";

/** The Help links, in this order. One list for the header dropdown, the mobile menu and the footer. */
export const HELP_LINKS = [
  { href: "/help/fabric-care", label: "Fabric & Care" },
  { href: "/help/size-guide", label: "Size Guide" },
  { href: "/policies/shipping", label: "Shipping" },
  { href: "/policies/returns", label: "Exchanges" },
  { href: CONTACT_PATH, label: "Contact" },
  // Opens the contact form with "Work with us" already chosen (prefillFromQuery).
  { href: `${CONTACT_PATH}?topic=work-with-us`, label: "Work with us" },
] as const;

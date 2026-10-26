// Shared Tailwind class strings for the admin screens.
export const inputClass =
  "w-full rounded-md border border-sage bg-cream-100 px-3 py-2 text-sm text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sage-700 disabled:bg-cream-300";

const buttonBase =
  "inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-700 disabled:cursor-not-allowed disabled:opacity-60";

export const primaryButtonClass = `${buttonBase} bg-sage-700 text-cream-100 hover:bg-ink-900`;
export const secondaryButtonClass = `${buttonBase} border border-line bg-cream-100 text-ink-900 hover:bg-cream-300`;
export const dangerButtonClass = `${buttonBase} border border-red-700 bg-cream-100 text-red-800 hover:bg-red-50`;

export const cardClass = "rounded-lg border border-line bg-cream-100 p-5";
export const labelClass = "block text-sm font-medium text-ink-900";
export const hintClass = "mt-1 text-xs text-ink-600";
export const linkClass = "font-medium text-ink-900 underline underline-offset-2 hover:text-ink-600";

export const statusStyles: Record<string, string> = {
  draft: "bg-cream-300 text-ink-900",
  active: "bg-green-100 text-green-900",
  archived: "bg-amber-100 text-amber-900",
  pending: "bg-amber-100 text-amber-900",
  approved: "bg-green-100 text-green-900",
  rejected: "bg-cream-300 text-ink-900",
};

/** One-line help for the photo description field (alt text), shown wherever it is asked for. */
export const ALT_HINT =
  "Describe the photo for people who can't see it, e.g. \"Sage kids' pajama set, front view\".";

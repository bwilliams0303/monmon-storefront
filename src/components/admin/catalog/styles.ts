// Shared Tailwind class strings for the admin screens.
export const inputClass =
  "w-full rounded-md border border-sage bg-cream px-3 py-2 text-sm text-moss focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-olive disabled:bg-oat";

const buttonBase =
  "inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive disabled:cursor-not-allowed disabled:opacity-60";

export const primaryButtonClass = `${buttonBase} bg-olive text-cream hover:bg-moss`;
export const secondaryButtonClass = `${buttonBase} border border-line bg-cream text-moss hover:bg-oat`;
export const dangerButtonClass = `${buttonBase} border border-red-700 bg-cream text-red-800 hover:bg-red-50`;

export const cardClass = "rounded-lg border border-line bg-cream p-5";
export const labelClass = "block text-sm font-medium text-moss";
export const hintClass = "mt-1 text-xs text-stone";
export const linkClass = "font-medium text-moss underline underline-offset-2 hover:text-stone";

export const statusStyles: Record<string, string> = {
  draft: "bg-oat text-moss",
  active: "bg-green-100 text-green-900",
  archived: "bg-amber-100 text-amber-900",
  pending: "bg-amber-100 text-amber-900",
  approved: "bg-green-100 text-green-900",
  rejected: "bg-oat text-moss",
};

/** One-line help for the photo description field (alt text), shown wherever it is asked for. */
export const ALT_HINT =
  "Describe the photo for people who can't see it, e.g. \"Sage kids' pajama set, front view\".";

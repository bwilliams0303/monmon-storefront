// Shared Tailwind class strings for the admin screens.
export const inputClass =
  "w-full rounded-md border border-sage bg-cream px-3 py-2 text-sm text-moss focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-olive disabled:bg-oat";

const buttonBase =
  "inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive disabled:cursor-not-allowed disabled:opacity-60";

export const primaryButtonClass = `${buttonBase} bg-olive text-cream hover:bg-moss`;
export const secondaryButtonClass = `${buttonBase} border border-line bg-cream text-moss hover:bg-oat`;
export const dangerButtonClass = `${buttonBase} border border-red-700 bg-cream text-red-800 hover:bg-red-50`;

/** Keyboard focus ring for admin controls that don't use the classes above. */
export const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive";

/** Buttons in the order screens' pop-up dialogs (src/components/admin/orders/list/modal.tsx). */
export const modalPrimaryButtonClass = `rounded-md bg-olive px-5 py-2.5 text-sm font-semibold text-cream hover:bg-moss disabled:cursor-not-allowed disabled:bg-olive/40 ${focusRing}`;
export const modalSecondaryButtonClass = `rounded-md border border-line bg-cream px-4 py-2.5 text-sm font-medium text-moss hover:bg-oat disabled:cursor-not-allowed disabled:text-stone ${focusRing}`;

/** The orders list's "Actions" menu button. */
export const ordersActionsButtonClass = `rounded-md bg-olive px-4 py-2 text-sm font-semibold text-cream hover:bg-moss disabled:bg-olive/40 ${focusRing}`;

/** The order page's action forms (src/components/admin/orders/action-form.tsx). */
export const orderActionButtonClasses = {
  primary:
    "rounded-md bg-olive px-6 py-3 text-base font-semibold text-cream hover:bg-moss disabled:cursor-not-allowed disabled:bg-olive/40",
  secondary:
    "rounded-md border border-line bg-cream px-4 py-2 text-sm font-medium text-moss hover:bg-oat disabled:cursor-not-allowed disabled:text-stone",
  danger:
    "rounded-md border border-red-700 bg-cream px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60",
} as const;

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

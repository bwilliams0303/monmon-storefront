// Shared Tailwind class strings for the admin screens.
export const inputClass =
  "w-full rounded-md border border-neutral-400 bg-white px-3 py-2 text-sm text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-900 disabled:bg-neutral-100";

const buttonBase =
  "inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:cursor-not-allowed disabled:opacity-60";

export const primaryButtonClass = `${buttonBase} bg-neutral-900 text-white hover:bg-neutral-700`;
export const secondaryButtonClass = `${buttonBase} border border-neutral-400 bg-white text-neutral-900 hover:bg-neutral-100`;
export const dangerButtonClass = `${buttonBase} border border-red-700 bg-white text-red-800 hover:bg-red-50`;

export const cardClass = "rounded-lg border border-neutral-200 bg-white p-5";
export const labelClass = "block text-sm font-medium text-neutral-900";
export const hintClass = "mt-1 text-xs text-neutral-600";
export const linkClass = "font-medium text-neutral-900 underline underline-offset-2 hover:text-neutral-600";

export const statusStyles: Record<string, string> = {
  draft: "bg-neutral-200 text-neutral-900",
  active: "bg-green-100 text-green-900",
  archived: "bg-amber-100 text-amber-900",
  pending: "bg-amber-100 text-amber-900",
  approved: "bg-green-100 text-green-900",
  rejected: "bg-neutral-200 text-neutral-900",
};

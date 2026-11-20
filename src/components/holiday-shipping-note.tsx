import { christmasShippingNotice } from "@/lib/holiday-shipping";

/** The Christmas order-by dates, while they still apply. Renders nothing after the last cutoff. */
export function HolidayShippingNote({
  className = "mt-3 max-w-xl",
  tone = "light",
}: {
  className?: string;
  /** "dark" on an Olive band. */
  tone?: "light" | "dark";
}) {
  const notice = christmasShippingNotice();
  return notice ? <p className={`${className} text-small ${tone === "dark" ? "text-on-olive" : "text-moss"}`}>{notice}</p> : null;
}

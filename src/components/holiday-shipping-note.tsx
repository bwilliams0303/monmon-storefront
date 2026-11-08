import { christmasShippingNotice } from "@/lib/holiday-shipping";

/** The Christmas order-by dates, while they still apply. Renders nothing after the last cutoff. */
export function HolidayShippingNote({ className = "mt-3 max-w-xl" }: { className?: string }) {
  const notice = christmasShippingNotice();
  return notice ? <p className={`${className} text-small text-moss`}>{notice}</p> : null;
}

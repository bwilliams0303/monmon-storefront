import { LemonMark } from "@/components/brand/lemon-mark";

/**
 * Placeholder logo: lemon mark plus the MON MON wordmark in Cormorant Garamond 600 capitals.
 * TODO: swap for /brand/mon-mon-logo.png (and /brand/lemon-mark.png) once the human drops the real
 * files into public/brand/ (see public/brand/README.md).
 *
 * The wordmark is sage-700 so it is readable at any size; sage-500 is only allowed at 24px and up.
 */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <LemonMark size={28} />
      <span className="font-display text-xl font-semibold uppercase leading-none tracking-[0.18em] text-sage-700">
        Mon Mon
      </span>
    </span>
  );
}

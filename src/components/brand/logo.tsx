import Image from "next/image";
import { LemonMark } from "@/components/brand/lemon-mark";

/**
 * Header logo: the lemon mark beside the MON MON wordmark set in Cormorant Garamond 600 capitals.
 * The stacked full logo is too tall for a header bar; it is used where there is room (FullLogo).
 *
 * The wordmark is sage-700 so it is readable at any size; sage-500 is only allowed at 24px and up.
 */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <LemonMark size={30} />
      <span className="font-display text-xl font-semibold uppercase leading-none tracking-[0.18em] text-sage-700">
        Mon Mon
      </span>
    </span>
  );
}

/** The full stacked logo (lemon over the MON MON wordmark) from public/brand/mon-mon-logo.png. */
export function FullLogo({ className = "", preload = false }: { className?: string; preload?: boolean }) {
  return (
    <Image
      src="/brand/mon-mon-logo.png"
      alt="Mon Mon"
      width={720}
      height={682}
      preload={preload}
      className={className}
    />
  );
}

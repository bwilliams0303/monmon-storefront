import Image from "next/image";

/**
 * Header wordmark: MON MON in Cormorant Garamond Semibold capitals, Warm White on the dark
 * olive-night navbar, with a short hairline under it (on-olive-line) like a seam. The lemon is kept
 * for the footer and small spots (brand guide), so the header carries the name alone.
 */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`flex flex-col items-center gap-2.5 ${className}`}>
      {/* The trailing letter-spacing is cancelled with a negative margin so the word stays centred. */}
      <span className="wordmark -mr-[0.32em] text-[17px] text-warm-white sm:text-[22px]">Mon Mon</span>
      <span aria-hidden="true" className="h-px w-8 bg-on-olive-line sm:w-12" />
    </span>
  );
}

/** The full stacked logo (lemon over the MON MON wordmark) from public/brand/mon-mon-logo.png, transparent. Footer and big spaces only; the header keeps <Logo />. */
export function FullLogo({ className = "", preload = false }: { className?: string; preload?: boolean }) {
  return (
    <Image
      src="/brand/mon-mon-logo.png"
      alt="Mon Mon"
      width={600}
      height={546}
      preload={preload}
      // Served as-is: the deployed image optimizer (OpenNext 3.9.14 with Next 16.3) fails on local
      // files ("s is not a function"), and this PNG is already small.
      unoptimized
      className={className}
    />
  );
}

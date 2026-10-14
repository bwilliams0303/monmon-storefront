import Image from "next/image";

/**
 * The lemon mark (lemon, crescent moon and leaf) from public/brand/lemon-mark.png.
 * The crescent is transparent, so use it on cream-100 or cream-200 only (the brand guide requires
 * that anyway). Decoration only: empty alt. `size` is the rendered height in pixels.
 */
export function LemonMark({ className, size = 32 }: { className?: string; size?: number }) {
  return (
    <Image
      src="/brand/lemon-mark.png"
      alt=""
      width={241}
      height={256}
      // Served as-is: the deployed image optimizer (OpenNext 3.9.14 with Next 16.3) fails on local
      // files ("s is not a function"), and this PNG is already small.
      unoptimized
      className={className}
      style={{ height: size, width: "auto" }}
    />
  );
}

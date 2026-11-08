import Image from "next/image";
import Link from "next/link";

/**
 * The home hero for the holidays (until the end of December). `page.tsx` swaps it in with one line;
 * swap `NightHero` back in afterwards, and delete this file.
 *
 * Same Olive Deep panel as `NightHero`, with the lemon hanging like an ornament: a thin string
 * comes down from a small evergreen bough at the top of the panel and ties at the lemon's stem, and a
 * few tiny stars sit around it. Kept to flat shapes in colours the brand already has (Sage,
 * Warm White, Lemon): no snow, no gradients, no face on the lemon. Everything but the text and the
 * button is `aria-hidden`, and nothing is drawn behind the headline.
 *
 * Compact on purpose (owner, 2026-11-07: "too big and empty"): no viewport-height minimum, about
 * 500px tall on a laptop. The bough, string and lemon are one "ornament" box with a fixed shape, so
 * they scale together and the string always meets the stem; the panel crops its right and bottom
 * edges, so the lemon fills its side instead of floating in it.
 *
 * Phones: the text, then a short lemon strip below it with the same ornament, smaller.
 */

/** The ornament is drawn in a 450 x 620 box: bough on top (450 x 150), lemon below it (440 wide). */

/** A bough drawn from above: a curved twig (450 wide) with needles hanging off both sides. */
const BOUGH_NEEDLES =
  "M438 15l-26 29M438 15l-32 -23M424 17l-26 29M424 17l-31 -22M411 18l-25 28M411 18l-31 -22M397 20l-24 28M397 20l-30 -21M384 22l-23 27M384 22l-30 -20M370 24l-23 27M370 24l-29 -20M356 26l-22 27M356 26l-29 -19M342 28l-21 26M342 28l-28 -18M328 30l-21 26M328 30l-28 -18M314 32l-20 25M314 32l-27 -17M299 35l-19 25M299 35l-26 -17M285 37l-19 24M285 37l-26 -16M271 40l-18 24M271 40l-25 -16M256 43l-17 23M256 43l-25 -15M242 45l-17 22M242 45l-24 -14M227 48l-16 22M227 48l-23 -14M212 51l-16 21M212 51l-23 -13M198 54l-15 21M198 54l-22 -13M183 58l-14 20M183 58l-22 -12M168 61l-14 20M168 61l-21 -12M153 64l-13 19M153 64l-20 -11M138 68l-13 18M138 68l-20 -11M123 72l-12 18M123 72l-19 -10M107 75l-12 17M107 75l-18 -10M92 79l-11 17M92 79l-18 -9M77 83l-11 16M77 83l-17 -9M61 87l-10 15M61 87l-16 -8M45 91l-10 15M45 91l-16 -8M30 96l-9 14M30 96l-15 -8M14 100l-9 14M14 100l-14 -7";
const BOUGH_TWIG = "M450 14Q250 34 14 100";

type Star = { x: number; y: number; size: number; color: "white" | "lemon"; dot?: boolean };

/** Where the stars sit, as % of the lemon column (wide) or the lemon strip (narrow), below the headline's lines, clear of the text. */
const STARS_WIDE: Star[] = [
  { x: 24, y: 82, size: 20, color: "white" },
  { x: 8, y: 90, size: 14, color: "lemon" },
  { x: 42, y: 70, size: 8, color: "white", dot: true },
  { x: 64, y: 8, size: 8, color: "lemon", dot: true },
];
const STARS_NARROW: Star[] = [
  { x: 9, y: 30, size: 20, color: "white" },
  { x: 24, y: 70, size: 14, color: "lemon" },
  { x: 14, y: 88, size: 8, color: "white", dot: true },
];

function Sparkle({ star, className }: { star: Star; className: string }) {
  const fill = star.color === "white" ? "var(--color-warm-white)" : "var(--color-lemon)";
  return (
    <svg
      width={star.size}
      height={star.size}
      viewBox="-10 -10 20 20"
      aria-hidden="true"
      focusable="false"
      className={`absolute -translate-x-1/2 -translate-y-1/2 ${className}`}
      style={{ left: `${star.x}%`, top: `${star.y}%` }}
    >
      {star.dot ? (
        <circle r="6" fill={fill} />
      ) : (
        <path d="M0 -10Q1.5 -1.5 10 0Q1.5 1.5 0 10Q-1.5 1.5 -10 0Q-1.5 -1.5 0 -10Z" fill={fill} />
      )}
    </svg>
  );
}

export function HolidayHero() {
  return (
    <section className="relative flex flex-col overflow-hidden bg-olive-deep text-warm-white lg:min-h-[480px] xl:min-h-[520px]">
      <div className="container-page relative z-10 flex flex-col pb-2 pt-10 sm:pt-14 lg:flex-1 lg:justify-center lg:py-16">
        <h1 className="font-display text-[clamp(3.25rem,1.4rem+6.2vw,6.5rem)] font-medium leading-[0.96] tracking-[-0.01em] lg:max-w-[6.3em] xl:max-w-[8.6em]">
          Christmas morning, all in one print.
        </h1>
        <div className="mt-8 sm:mt-10">
          <Link href="/collections/all" className="btn-light btn-xl focus-visible:outline-warm-white">
            Shop Now
          </Link>
        </div>
      </div>
      <div
        aria-hidden="true"
        className="relative mt-4 h-[270px] overflow-hidden sm:-mt-16 sm:h-[320px] lg:absolute lg:inset-y-0 lg:right-0 lg:mt-0 lg:h-auto lg:w-[46%]"
      >
        {STARS_WIDE.map((star) => (
          <Sparkle key={`w${star.x}-${star.y}`} star={star} className="max-lg:hidden" />
        ))}
        {STARS_NARROW.map((star) => (
          <Sparkle key={`n${star.x}-${star.y}`} star={star} className="lg:hidden" />
        ))}
        {/* The ornament: bough, string and lemon in one box (450 x 620 units). The string runs from
            the twig (55 units down, 319 across) to the stem's fork (209 down), so it meets both. */}
        <div className="absolute right-[4%] top-0 aspect-[450/620] lg:-top-5 w-[235px] sm:w-[285px] lg:w-[380px] xl:w-[440px]">
          <svg
            viewBox="0 -24 450 150"
            focusable="false"
            className="absolute left-0 top-0 h-auto w-full"
            fill="none"
            stroke="var(--color-sage)"
            strokeLinecap="round"
          >
            <path d={BOUGH_TWIG} strokeWidth="3" />
            <path d={BOUGH_NEEDLES} strokeWidth="2.5" />
          </svg>
          <div className="absolute left-[70.9%] top-[8.9%] h-[24.8%] w-[2px] -translate-x-1/2 bg-on-olive-line" />
          <Image
            src="/brand/lemon-mark-large.png"
            alt=""
            width={1600}
            height={1710}
            priority
            unoptimized
            className="absolute left-[5.3%] top-[22.6%] h-auto w-[97.8%] max-w-none"
          />
        </div>
      </div>
    </section>
  );
}

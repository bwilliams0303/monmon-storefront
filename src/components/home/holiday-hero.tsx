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
 * Phones: the text, then the lemon strip below it, with a smaller bough at the top of the strip.
 */

/** A bough drawn from above: a curved twig (450 wide) with needles hanging off both sides. */
const BOUGH_NEEDLES =
  "M438 15l-26 29M438 15l-32 -23M424 17l-26 29M424 17l-31 -22M411 18l-25 28M411 18l-31 -22M397 20l-24 28M397 20l-30 -21M384 22l-23 27M384 22l-30 -20M370 24l-23 27M370 24l-29 -20M356 26l-22 27M356 26l-29 -19M342 28l-21 26M342 28l-28 -18M328 30l-21 26M328 30l-28 -18M314 32l-20 25M314 32l-27 -17M299 35l-19 25M299 35l-26 -17M285 37l-19 24M285 37l-26 -16M271 40l-18 24M271 40l-25 -16M256 43l-17 23M256 43l-25 -15M242 45l-17 22M242 45l-24 -14M227 48l-16 22M227 48l-23 -14M212 51l-16 21M212 51l-23 -13M198 54l-15 21M198 54l-22 -13M183 58l-14 20M183 58l-22 -12M168 61l-14 20M168 61l-21 -12M153 64l-13 19M153 64l-20 -11M138 68l-13 18M138 68l-20 -11M123 72l-12 18M123 72l-19 -10M107 75l-12 17M107 75l-18 -10M92 79l-11 17M92 79l-18 -9M77 83l-11 16M77 83l-17 -9M61 87l-10 15M61 87l-16 -8M45 91l-10 15M45 91l-16 -8M30 96l-9 14M30 96l-15 -8M14 100l-9 14M14 100l-14 -7";
const BOUGH_TWIG = "M450 14Q250 34 14 100";

type Star = { x: number; y: number; size: number; color: "white" | "lemon"; dot?: boolean };

/** Where the stars sit, as % of the lemon column (wide) or the lemon strip (narrow), clear of the text. */
const STARS_WIDE: Star[] = [
  { x: 15, y: 17, size: 20, color: "white" },
  { x: 44, y: 50, size: 14, color: "lemon" },
  { x: 40, y: 58, size: 8, color: "white", dot: true },
  { x: 46, y: 70, size: 20, color: "white" },
  { x: 33, y: 82, size: 14, color: "lemon" },
  { x: 91, y: 28, size: 18, color: "white" },
  { x: 60, y: 46, size: 7, color: "lemon", dot: true },
];
const STARS_NARROW: Star[] = [
  { x: 9, y: 22, size: 22, color: "white" },
  { x: 27, y: 12, size: 8, color: "lemon", dot: true },
  { x: 34, y: 46, size: 15, color: "lemon" },
  { x: 14, y: 64, size: 8, color: "white", dot: true },
  { x: 40, y: 80, size: 20, color: "white" },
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
    <section className="relative flex flex-col overflow-hidden bg-olive-deep text-warm-white lg:min-h-[85svh]">
      <div className="container-page relative z-10 flex flex-col pb-4 pt-14 sm:pt-20 lg:flex-1 lg:justify-center lg:py-24">
        <h1 className="font-display text-[clamp(3.25rem,1.4rem+6.2vw,6.5rem)] font-medium leading-[0.96] tracking-[-0.01em] lg:max-w-[6.3em] xl:max-w-[8.6em]">
          Christmas morning, all in one print.
        </h1>
        <div className="mt-10 sm:mt-12">
          <Link href="/collections/all" className="btn-light btn-xl focus-visible:outline-warm-white">
            Shop Now
          </Link>
        </div>
      </div>
      <div
        aria-hidden="true"
        className="relative mt-6 h-[340px] overflow-hidden sm:h-[460px] lg:absolute lg:inset-y-0 lg:right-0 lg:mt-0 lg:h-auto lg:w-[44%] lg:overflow-visible"
      >
        {STARS_WIDE.map((star) => (
          <Sparkle key={`w${star.x}-${star.y}`} star={star} className="max-lg:hidden" />
        ))}
        {STARS_NARROW.map((star) => (
          <Sparkle key={`n${star.x}-${star.y}`} star={star} className="lg:hidden" />
        ))}
        {/* The lemon and its string. The string ties at the stem's fork (67% across, 15% down the
            picture) and runs up to the bough. */}
        <div className="absolute -right-[2%] top-[26%] aspect-[1600/1710] h-[72%] lg:-right-[3%] lg:top-[24%] lg:h-[74%]">
          <div className="absolute bottom-[85.4%] left-[67%] h-[calc(50.7%-22px)] w-[2px] -translate-x-1/2 bg-on-olive-line lg:h-[calc(47%-38px)]" />
          <Image
            src="/brand/lemon-mark-large.png"
            alt=""
            width={1600}
            height={1710}
            priority
            unoptimized
            className="relative h-full w-full max-w-none"
          />
        </div>
        <svg
          viewBox="0 -24 450 150"
          focusable="false"
          className="absolute right-0 top-0 h-auto w-[300px] max-w-none lg:w-[450px]"
          fill="none"
          stroke="var(--color-sage)"
          strokeLinecap="round"
        >
          <path d={BOUGH_TWIG} strokeWidth="3" />
          <path d={BOUGH_NEEDLES} strokeWidth="2.5" />
        </svg>
      </div>
    </section>
  );
}

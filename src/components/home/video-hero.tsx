import Link from "next/link";
import { HeroVideoPlayer } from "@/components/home/hero-video-player";
import { heroHeadline } from "@/lib/hero-video/headline";
import { heroVideoUrls } from "@/lib/hero-video/urls";

/**
 * The home hero: a slow family video behind a small text panel in the bottom-left corner.
 *
 * The server renders the poster as a plain <img> in a fixed-size box, so the poster is the first
 * paint (and the LCP) and nothing shifts when the video arrives. `HeroVideoPlayer` adds the <video>
 * on top after the page loads. The video comes from the images CDN (`IMAGES_CDN_URL`); without it
 * the hero is the poster only.
 */

const POSTER = "/photos/hero-poster.jpg";

export function VideoHero() {
  const urls = heroVideoUrls(process.env.IMAGES_CDN_URL);

  return (
    <section className="relative h-[max(480px,70svh)] overflow-hidden bg-olive-night md:h-[clamp(440px,62vh,600px)]">
      {/* eslint-disable-next-line @next/next/no-img-element -- the first paint: a plain img with high priority and no resizing */}
      <img
        src={POSTER}
        alt=""
        fetchPriority="high"
        decoding="async"
        className="absolute inset-0 h-full w-full object-cover object-center"
      />
      {urls && <HeroVideoPlayer urls={urls} poster={POSTER} />}
      <div className="absolute inset-x-4 bottom-4 z-10 bg-olive-night/80 p-5 text-warm-white md:inset-x-auto md:bottom-8 md:left-8 md:max-w-[400px] md:p-7">
        <h1 className="font-display text-[30px] font-medium leading-[1.08] md:text-[40px]">{heroHeadline()}</h1>
        <p className="mt-2 text-[15px] md:text-base">Made to match, baby to adult.</p>
        <Link
          href="/collections/all"
          className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full bg-lemon px-7 text-base font-medium text-olive-night transition-colors hover:bg-lemon-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lemon"
        >
          Shop now
        </Link>
      </div>
    </section>
  );
}

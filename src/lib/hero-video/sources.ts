import type { HeroVideoUrls } from "./urls";

/** What the hero plays: nothing (poster only), the phone file, or the desktop files. */
export type HeroVideoMode = "none" | "phone" | "desktop";

export type HeroVideoSource = { src: string; type: string };

/** Phones are under Tailwind's `md` breakpoint (768px). */
export const PHONE_QUERY = "(max-width: 767px)";
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function heroVideoMode({ reducedMotion, phone }: { reducedMotion: boolean; phone: boolean }): HeroVideoMode {
  if (reducedMotion) return "none";
  return phone ? "phone" : "desktop";
}

/** The <source> elements for a mode, in the order the browser should try them (WebM first). */
export function heroVideoSources(mode: HeroVideoMode, urls: HeroVideoUrls): HeroVideoSource[] {
  if (mode === "none") return [];
  if (mode === "phone") return [{ src: urls.mp4720, type: "video/mp4" }];
  return [
    { src: urls.webm1080, type: "video/webm" },
    { src: urls.mp41080, type: "video/mp4" },
  ];
}

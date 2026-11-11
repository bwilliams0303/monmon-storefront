/**
 * The photo layers of a home print carousel, as plain data so the crossfade rules can be tested.
 *
 * Every change (autoplay, previous, next, swipe, chip) fades the new photo IN on top of the photos
 * already showing, which stay fully opaque underneath until it has finished. So nothing ever dips to
 * the empty photo colour, and previous and next look the same. Going back to a photo that is still
 * in the stack fades the photos above it OUT instead (a reversal mid-fade simply runs backwards).
 * When the photo on top has finished fading in, the layers under it are dropped.
 */
export type Layer = {
  /** The slide shown by this layer. */
  i: number;
  /** Fading out to reveal a layer below it; removed when the fade ends. */
  leaving: boolean;
  /** Added after the page loaded, so it must start from transparent (the first photo must not fade in on load). */
  fresh: boolean;
};

export type CarouselPos = {
  /** The slide on show: the top layer that is not leaving. */
  index: number;
  /** The slide shown before the last change; kept in the page so going back is instant to load. */
  prev: number | null;
  /** Bottom to top. */
  layers: Layer[];
};

/** A cap for when fades never report their end (reduced motion, or a browser without @starting-style). */
export const MAX_LAYERS = 4;

export function initialPos(): CarouselPos {
  return { index: 0, prev: null, layers: [{ i: 0, leaving: false, fresh: false }] };
}

/** Show slide `n`. `instant` (reduced motion) swaps the photo with no layers to fade. */
export function goTo(pos: CarouselPos, n: number, instant: boolean): CarouselPos {
  if (n === pos.index) return pos;
  if (instant) return { index: n, prev: pos.index, layers: [{ i: n, leaving: false, fresh: false }] };
  const at = pos.layers.findIndex((l) => l.i === n);
  const layers =
    at >= 0
      ? pos.layers.map((l, k) => (k < at ? l : { ...l, leaving: k > at }))
      : [...pos.layers, { i: n, leaving: false, fresh: true }].slice(-MAX_LAYERS);
  return { index: n, prev: pos.index, layers };
}

/** A layer's opacity fade ended: drop it if it was leaving, or drop what it now covers if it is the photo on show. */
export function settle(pos: CarouselPos, i: number): CarouselPos {
  const at = pos.layers.findIndex((l) => l.i === i);
  if (at < 0) return pos;
  if (pos.layers[at].leaving) return { ...pos, layers: pos.layers.filter((_, k) => k !== at) };
  if (i === pos.index && at > 0) return { ...pos, layers: pos.layers.slice(at) };
  return pos;
}

/** The slides to keep in the page, in slide order (a stable DOM order, so React never moves a photo mid-fade). */
export function mounted(pos: CarouselPos, count: number): number[] {
  const next = count > 1 ? (pos.index + 1) % count : null;
  const all = [pos.prev, ...pos.layers.map((l) => l.i), next].filter((i): i is number => i !== null);
  return [...new Set(all)].sort((a, b) => a - b);
}

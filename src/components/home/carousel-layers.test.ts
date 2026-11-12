import { describe, expect, it } from "vitest";
import { goTo, initialPos, MAX_LAYERS, mounted, settle, type CarouselPos } from "./carousel-layers";

const shown = (p: CarouselPos) => p.layers.filter((l) => !l.leaving).map((l) => l.i);

describe("carousel layers", () => {
  it("starts on the first photo, which must not fade in on load, with the next one kept in the page", () => {
    const p = initialPos();
    expect(p.index).toBe(0);
    expect(p.layers).toEqual([{ i: 0, leaving: false, fresh: false }]);
    expect(mounted(p, 5)).toEqual([0, 1]);
    expect(mounted(p, 1)).toEqual([0]);
  });

  it("going back (Previous from the first photo) adds the photo on top, to fade in, like going forward", () => {
    const back = goTo(initialPos(), 4, false);
    expect(back.index).toBe(4);
    expect(back.layers).toEqual([
      { i: 0, leaving: false, fresh: false },
      { i: 4, leaving: false, fresh: true },
    ]);
    const forward = goTo(initialPos(), 1, false);
    expect(forward.layers.map((l) => l.i)).toEqual([0, 1]);
    expect(forward.layers[1].fresh).toBe(true);
  });

  it("keeps the old photo fully shown underneath until the new one has faded in, then drops it", () => {
    const p = goTo(initialPos(), 1, false);
    expect(shown(p)).toEqual([0, 1]);
    // The old photo's own fade ending changes nothing.
    expect(settle(p, 0)).toBe(p);
    const done = settle(p, 1);
    expect(done.layers).toEqual([{ i: 1, leaving: false, fresh: true }]);
    // The one just left stays in the page, hidden, so going back is quick to load.
    expect(done.prev).toBe(0);
    expect(mounted(done, 5)).toEqual([0, 1, 2]);
  });

  it("a reversal mid-fade fades the newer photo back out instead of cutting", () => {
    const fwd = goTo(initialPos(), 1, false);
    const back = goTo(fwd, 0, false);
    expect(back.index).toBe(0);
    expect(back.layers).toEqual([
      { i: 0, leaving: false, fresh: false },
      { i: 1, leaving: true, fresh: true },
    ]);
    expect(settle(back, 1).layers).toEqual([{ i: 0, leaving: false, fresh: false }]);
    // And forward again before it has gone: it fades back in.
    expect(shown(goTo(back, 1, false))).toEqual([0, 1]);
  });

  it("quick clicks stack photos, each fading in over the last, and are capped", () => {
    let p = initialPos();
    for (const n of [1, 2, 3, 4, 0, 1]) p = goTo(p, n, false);
    expect(p.layers).toHaveLength(MAX_LAYERS);
    expect(p.layers[p.layers.length - 1].i).toBe(1);
    expect(p.index).toBe(1);
  });

  it("with reduced motion it swaps the photo at once, with no layers left to fade", () => {
    const p = goTo(goTo(initialPos(), 1, false), 3, true);
    expect(p).toEqual({ index: 3, prev: 1, layers: [{ i: 3, leaving: false, fresh: false }] });
  });

  it("showing the photo already on show changes nothing", () => {
    const p = initialPos();
    expect(goTo(p, 0, false)).toBe(p);
  });

  it("keeps the photos in slide order, so React never moves one mid-fade", () => {
    const p = goTo(goTo(initialPos(), 4, false), 2, false);
    expect(mounted(p, 5)).toEqual([0, 2, 3, 4]);
  });
});

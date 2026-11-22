import type { CatalogImage } from "@/lib/catalog/types";

/** Whether a gallery video should be playing right now. Pure, so the rules can be tested. */
export function shouldPlayVideo(state: {
  /** At least a third of it is on screen (and, on phones, it is not scrolled out of its row). */
  visible: boolean;
  reducedMotion: boolean;
  /** What the shopper chose with the pause/play button; null until they use it. */
  userChoice: "play" | "pause" | null;
  /** The larger viewer is open and shows its own copy. */
  viewerOpen: boolean;
}): boolean {
  if (state.viewerOpen || !state.visible) return false;
  if (state.userChoice) return state.userChoice === "play";
  return !state.reducedMotion;
}

/** Previous or next item in the viewer, wrapping round at both ends. */
export function stepIndex(index: number, total: number, delta: 1 | -1): number {
  if (total <= 0) return 0;
  return (index + delta + total) % total;
}

/** The items next to the open one, whose large picture is worth loading ahead of time. */
export function neighbourIndexes(index: number, total: number): number[] {
  if (total <= 1) return [];
  return [...new Set([stepIndex(index, total, -1), stepIndex(index, total, 1)])].filter((i) => i !== index);
}

/** 1 (next), -1 (previous) or 0 (not a swipe) from a finger's travel: mostly sideways and long enough. */
export function swipeStep(dx: number, dy: number): 1 | -1 | 0 {
  if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}

/** Width over height, falling back to 4:5 (the gallery's shape) for a broken row. */
export function aspectRatio(image: Pick<CatalogImage, "width" | "height">): number {
  return image.width > 0 && image.height > 0 ? image.width / image.height : 0.8;
}

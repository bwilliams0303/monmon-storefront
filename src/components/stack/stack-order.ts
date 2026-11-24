/**
 * The order of a photo-print stack, as plain data so the rules can be tested.
 *
 * A stack of N photos shows at most MAX_PRINTS prints at once. Each print is a "slot" (a card
 * that stays in the page); `photos[slot]` is the photo it shows and `order` lists the slots from
 * front to back. The photos in the stack are always consecutive (the front photo, then the next
 * ones, wrapping round). With five photos or fewer a slot keeps its photo for good; with more,
 * the print that leaves the front is handed the next unseen photo as it tucks in at the back
 * (and the print pulled from the back is handed the photo before the front one).
 */
export const MAX_PRINTS = 5;

export type StackView = {
  /** Slot indexes, front to back. */
  order: number[];
  /** The photo each slot shows, by slot. */
  photos: number[];
};

/** How many prints are drawn for `count` photos. */
export const printCount = (count: number): number => Math.min(Math.max(count, 0), MAX_PRINTS);

export function initialView(count: number): StackView {
  const k = printCount(count);
  const slots = Array.from({ length: k }, (_, i) => i);
  return { order: slots, photos: [...slots] };
}

/** The photo on top. */
export const topPhoto = (view: StackView): number => view.photos[view.order[0]];

/** The photos in the stack, front to back. */
export const photosInOrder = (view: StackView): number[] => view.order.map((slot) => view.photos[slot]);

/** The front print goes to the back. */
export function rotateNext(view: StackView, count: number): StackView {
  if (view.order.length < 2) return view;
  const [front, ...rest] = view.order;
  const back = rest[rest.length - 1];
  const photos = [...view.photos];
  photos[front] = (view.photos[back] + 1) % count;
  return { order: [...rest, front], photos };
}

/** The back print comes to the front. */
export function rotatePrev(view: StackView, count: number): StackView {
  if (view.order.length < 2) return view;
  const back = view.order[view.order.length - 1];
  const front = view.order[0];
  const photos = [...view.photos];
  photos[back] = (view.photos[front] - 1 + count) % count;
  return { order: [back, ...view.order.slice(0, -1)], photos };
}

/** How to get `photo` on top: one print forward, one back, a re-layout, or nothing to do. */
export function moveKind(view: StackView, photo: number, count: number): "none" | "next" | "prev" | "jump" {
  if (count < 2) return "none";
  const d = (photo - topPhoto(view) + count) % count;
  if (d === 0) return "none";
  if (d === 1) return "next";
  if (d === count - 1) return "prev";
  return "jump";
}

/** Put `photo` on top with the photos after it behind, keeping every print that is still in the stack. */
export function jumpTo(view: StackView, photo: number, count: number): StackView {
  const k = view.order.length;
  const wanted = Array.from({ length: k }, (_, j) => (photo + j) % count);
  const free = view.order.filter((slot) => !wanted.includes(view.photos[slot]));
  const photos = [...view.photos];
  const order = wanted.map((p) => {
    const held = view.order.find((slot) => view.photos[slot] === p);
    if (held !== undefined) return held;
    const slot = free.shift()!;
    photos[slot] = p;
    return slot;
  });
  return { order, photos };
}

/** A print's resting pose by position in the stack (x px, y px, rotation deg). */
export const POSES: readonly (readonly [number, number, number])[] = [
  [0, 0, -2],
  [14, 8, 3.2],
  [-16, 12, -5],
  [9, -9, 1.6],
  [-6, 4, -0.8],
];

export function pose(position: number): string {
  const [x, y, deg] = POSES[Math.min(position, POSES.length - 1)];
  return `translate(${x}px, ${y}px) rotate(${deg}deg)`;
}

/** How long each print stays on top during autoplay. */
export const SLIDE_MS = 4500;
/** How soon the stack moves on once a video on top has finished. */
export const AFTER_VIDEO_MS = 700;
/** Longest the stack waits for a video to finish (videos are trimmed to 60 seconds; a stalled one must not stop the stack for good). */
export const VIDEO_WAIT_LIMIT_MS = 75_000;

/**
 * How long autoplay waits before the next print, for the photo on top. A photo waits SLIDE_MS. A
 * video plays through first: the stack waits for it to finish (up to a limit), then moves on almost
 * at once. A video that cannot play (blocked, broken file) is treated as its cover photo.
 */
export function autoplayWait(top: { isVideo: boolean; videoFailed: boolean; videoEnded: boolean }): number {
  if (!top.isVideo || top.videoFailed) return SLIDE_MS;
  return top.videoEnded ? AFTER_VIDEO_MS : VIDEO_WAIT_LIMIT_MS;
}

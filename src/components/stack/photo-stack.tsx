"use client";

import Link from "next/link";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import { ChevronLeftIcon, ChevronRightIcon, PauseIcon, PlayIcon } from "@/components/icons";
import { useReducedMotion, useTabVisible } from "@/lib/hooks/motion";
import {
  autoplayWait,
  initialView,
  jumpTo,
  moveKind,
  pose,
  printCount,
  rotateNext,
  rotatePrev,
  topPhoto,
  type StackView,
} from "./stack-order";

/** One photo of a stack: the image, and the two caption halves under it (either may be empty). */
export type StackItem = {
  key: string;
  src: string;
  srcSet?: string;
  width: number;
  height: number;
  /** The top print is the only one read out; "" when the page already names the photo. */
  alt: string;
  /** CSS object-position, for photos that need a different crop focus. */
  focus?: string;
  left?: string;
  right?: string;
  /** Set when the photo is the cover of a silent video, which plays while its print is on top. */
  videoUrl?: string;
  /** Where the print goes when it is clicked or tapped on top (the product, the story, ...). */
  href?: string;
};

export type StackHandle = {
  /** Bring a photo to the front (the chips use it). `announcement` is read out politely when given. */
  goTo: (photo: number, announcement?: string) => void;
};

/** How far a finger has to travel sideways to count as a swipe. */
const SWIPE_PX = 40;
/** The front print slides out to the side (next) or the back print is pulled out (previous). */
const OUT_NEXT = "translate(78%, -7%) rotate(11deg)";
const OUT_PREV = "translate(-78%, -7%) rotate(-11deg)";
const EASE_OUT = "cubic-bezier(.35,.6,.35,1)";
const EASE_IN = "cubic-bezier(.25,.7,.3,1)";
/** Presses that arrive while a print is moving wait their turn, up to this many. */
const MAX_QUEUED = 4;
/** The `sizes` of a print's photo (also used to preload the right file from its srcset). */
const PHOTO_SIZES = "(min-width: 1024px) 400px, 80vw";
/** Longest wait for a new photo to download before its print lands anyway (a slow connection). */
const PRELOAD_TIMEOUT_MS = 2500;

/**
 * Downloads and decodes a photo before a print shows it, once per file for the whole page. With more
 * than five photos a print is handed a photo it has never shown as it tucks in at the back; without
 * this its frame showed empty (a pale flash) until the file arrived (owner, 2026-11-20).
 */
const preloaded = new Map<string, Promise<void>>();
function preloadPhoto(item: StackItem): Promise<void> {
  const key = item.srcSet ?? item.src;
  let ready = preloaded.get(key);
  if (!ready) {
    const img = new Image();
    img.sizes = PHOTO_SIZES;
    if (item.srcSet) img.srcset = item.srcSet;
    img.src = item.src;
    ready = img.decode().catch(() => {});
    preloaded.set(key, ready);
  }
  return ready;
}

/** The photos `next` shows that `current` does not (the ones a move hands to a print). */
function incomingPhotos(current: StackView, next: StackView): number[] {
  return next.photos.filter((photo, slot) => current.photos[slot] !== photo);
}

type Move = { step: 1 | -1 } | { jump: number };

const noSubscription = () => () => {};

/**
 * A stack of photo prints (cream mat, caption, soft paper shadow) that shuffles through its photos.
 * Next (arrow, autoplay, swipe left, or a click on a print without a link): the front print slides
 * out and tucks in at the back while the others move up a pose. A print with an `href` is a link
 * while it is on top: a click or tap opens it, and a swipe still only shuffles. Previous: the back print is pulled out and lands on
 * top. At most five prints are drawn however many photos there are (see stack-order.ts).
 *
 * It plays by itself only while it is on screen, the tab is showing and nobody is hovering,
 * focused inside it or has paused it (`held` lets the caller add its own hold, such as chips); with
 * reduced motion it never plays by itself and the prints reorder at once. A print with one photo
 * has no controls. Moves use the Web Animations API on transform only. The polite status line is
 * silent during autoplay and reads `describe(photo)` after a person's press.
 *
 * A print whose photo is a video's cover plays the video, silently and once, each time it comes to
 * the front (owner, 2026-11-24). Autoplay waits for it to finish and then moves on as usual. The
 * video pauses with the pause button, off screen and in a background tab, and never plays by itself
 * with reduced motion (the cover photo shows instead).
 */
export function PhotoStack({
  items,
  label,
  describe,
  held = false,
  stagger = 0,
  ringClass = "",
  className = "",
  onTopChange,
  ref,
}: {
  items: StackItem[];
  /** Names the group for screen readers, e.g. "Blossom photos". */
  label: string;
  /** The words for the status line after previous or next. */
  describe?: (photo: number) => string;
  /** The caller holds the autoplay (e.g. while a chip has focus). */
  held?: boolean;
  /** Extra wait (ms) before the first change, so stacks on one page do not all move together. */
  stagger?: number;
  /** Focus ring classes for the dark bands. */
  ringClass?: string;
  className?: string;
  /** Called with the photo on top whenever it changes (when a move starts). */
  onTopChange?: (photo: number) => void;
  ref?: Ref<StackHandle>;
}) {
  const count = items.length;
  const many = count > 1;

  const [view, setView] = useState<StackView>(() => initialView(count));
  const [top, setTop] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  // Pressing Play while hovering or focused wins over the hold, until the pointer and focus leave.
  const [resumed, setResumed] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  // The video photo that has finished playing on top, and the ones that could not play.
  const [endedVideo, setEndedVideo] = useState<number | null>(null);
  const [failedVideos, setFailedVideos] = useState<ReadonlySet<number>>(() => new Set());

  const reducedMotion = useReducedMotion();
  const tabVisible = useTabVisible();
  // The buttons only do something once the page has loaded, so they are not in the server's HTML.
  const interactive = useSyncExternalStore(noSubscription, () => true, () => false);

  const stageRef = useRef<HTMLDivElement>(null);
  const cards = useRef<(HTMLElement | null)[]>([]);
  const viewRef = useRef(view);
  const topRef = useRef(0);
  const busy = useRef(false);
  const queue = useRef<Move[]>([]);
  const alive = useRef(true);
  const firstChange = useRef(true);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;

  const hold = (hovered || focused) && !resumed;
  const running = many && !reducedMotion && !userPaused && !hold && !held && onScreen && tabVisible;

  useEffect(() => {
    alive.current = true;
    const el = stageRef.current;
    const observer = el ? new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), { threshold: 0.2 }) : null;
    if (el) observer?.observe(el);
    const running = cards.current;
    return () => {
      alive.current = false;
      observer?.disconnect();
      for (const card of running) card?.getAnimations().forEach((a) => a.cancel());
    };
  }, []);

  function commit(next: StackView) {
    viewRef.current = next;
    flushSync(() => setView(next));
  }

  /** Resolves once every photo `next` hands to a print is downloaded (or after a time limit). */
  function photosReady(current: StackView, next: StackView): Promise<void> {
    const loads = incomingPhotos(current, next).map((photo) => preloadPhoto(items[photo]));
    if (loads.length === 0) return Promise.resolve();
    return Promise.race([
      Promise.all(loads).then(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, PRELOAD_TIMEOUT_MS)),
    ]);
  }

  /** Swaps to `next` without animation once its new photos are ready, then runs the next move. */
  function commitWhenReady(current: StackView, next: StackView) {
    busy.current = true;
    void photosReady(current, next).then(() => {
      if (!alive.current) return;
      commit(next);
      busy.current = false;
      run();
    });
  }

  /** Runs the next waiting move, one at a time. */
  function run() {
    if (busy.current || !alive.current) return;
    const move = queue.current.shift();
    if (!move) return;
    const v = viewRef.current;
    const kind = "jump" in move ? moveKind(v, move.jump, count) : move.step === 1 ? "next" : "prev";
    if (kind === "none") return run();
    if (kind === "jump") {
      commitWhenReady(v, jumpTo(v, (move as { jump: number }).jump, count));
      return;
    }
    const forward = kind === "next";
    const slot = forward ? v.order[0] : v.order[v.order.length - 1];
    const card = cards.current[slot];
    const next = forward ? rotateNext(v, count) : rotatePrev(v, count);
    if (reducedRef.current || !card || !card.animate) {
      commitWhenReady(v, next);
      return;
    }
    busy.current = true;
    // Start downloading the photo this print is handed now, while it slides out.
    const ready = photosReady(v, next);
    const last = v.order.length - 1;
    const out = forward ? OUT_NEXT : OUT_PREV;
    const from = pose(forward ? 0 : last);
    const to = pose(forward ? last : 0);
    // The print is moved by animations only; its resting transform changes underneath without a tween.
    card.style.transition = "none";
    const leave = card.animate([{ transform: from }, { transform: out }], {
      duration: forward ? 360 : 340,
      easing: EASE_OUT,
      fill: "forwards",
    });
    leave.onfinish = () => {
      // The print waits outside the stack (the leave animation holds it there) until its new photo
      // is ready, so it never lands with an empty frame.
      void ready.then(() => {
        if (!alive.current) return;
        commit(next);
        const land = card.animate([{ transform: out }, { transform: to }], {
          duration: 440,
          easing: EASE_IN,
          fill: "forwards",
        });
        leave.cancel();
        land.onfinish = () => {
          land.cancel();
          card.style.transition = "";
          busy.current = false;
          run();
        };
      });
    };
  }

  function request(move: Move) {
    if (queue.current.length >= MAX_QUEUED) return;
    queue.current.push(move);
    run();
  }

  function setTopPhoto(photo: number) {
    topRef.current = photo;
    setTop(photo);
    setEndedVideo(null);
    onTopChange?.(photo);
  }

  function step(delta: 1 | -1, byPerson: boolean) {
    if (!many || queue.current.length >= MAX_QUEUED) return;
    const next = (topRef.current + delta + count) % count;
    setTopPhoto(next);
    setAnnouncement(byPerson ? (describe?.(next) ?? "") : "");
    request({ step: delta });
  }

  useImperativeHandle(ref, () => ({
    goTo(photo, message) {
      if (photo === topRef.current || photo < 0 || photo >= count || queue.current.length >= MAX_QUEUED) return;
      setTopPhoto(photo);
      setAnnouncement(message ?? "");
      request({ jump: photo });
    },
  }));

  // Fetch the photos the next move either way will need, ahead of time, while the stack is on screen.
  useEffect(() => {
    if (!onScreen || count <= printCount(count)) return;
    for (const next of [rotateNext(view, count), rotatePrev(view, count)]) {
      for (const photo of incomingPhotos(view, next)) void preloadPhoto(items[photo]);
    }
  }, [view, onScreen, count, items]);

  useEffect(() => {
    if (!running) return;
    const wait =
      autoplayWait({ isVideo: Boolean(items[top]?.videoUrl), videoFailed: failedVideos.has(top), videoEnded: endedVideo === top }) +
      (firstChange.current ? stagger : 0);
    firstChange.current = false;
    const timer = setTimeout(() => step(1, false), wait);
    return () => clearTimeout(timer);
    // step reads refs only, so it is not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, top, stagger, endedVideo, failedVideos, items]);

  function setHover(value: boolean) {
    setHovered(value);
    if (!value && !focused) setResumed(false);
  }
  function setFocus(value: boolean) {
    setFocused(value);
    if (!value && !hovered) setResumed(false);
  }

  function togglePlay() {
    if (userPaused) {
      setUserPaused(false);
      setResumed(true);
    } else {
      setUserPaused(true);
    }
  }

  function swipeStart(e: PointerEvent) {
    swiped.current = false;
    swipe.current = many && e.pointerType !== "mouse" ? { x: e.clientX, y: e.clientY } : null;
  }
  function swipeEnd(e: PointerEvent) {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > 1.5 * Math.abs(dy)) {
      swiped.current = true;
      step(dx < 0 ? 1 : -1, true);
    }
  }

  const k = printCount(count);
  // Hovering does not stop a video, only the pause button, leaving the screen or a hidden tab.
  const videosPlay = !reducedMotion && !userPaused && onScreen && tabVisible;
  const shownOnTop = topPhoto(view);
  const position = (slot: number) => view.order.indexOf(slot);

  return (
    <div
      className={`grid justify-items-center gap-6 ${className}`}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHover(true);
      }}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false);
      }}
    >
      <div
        ref={stageRef}
        role={many ? "group" : undefined}
        aria-roledescription={many ? "carousel" : undefined}
        aria-label={many ? label : undefined}
        tabIndex={many && interactive ? 0 : undefined}
        className={`photo-stack ${many ? "cursor-pointer touch-pan-y" : ""} ${ringClass}`}
        onKeyDown={(e) => {
          if (!many) return;
          if (e.key === "ArrowRight") {
            e.preventDefault();
            step(1, true);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            step(-1, true);
          }
        }}
        onClick={(e) => {
          if (swiped.current) {
            swiped.current = false;
            return;
          }
          // A click on the top print's link opens it (Link handles that); anywhere else shuffles.
          if ((e.target as HTMLElement).closest("a")) return;
          step(1, true);
        }}
        onPointerDown={swipeStart}
        onPointerUp={swipeEnd}
        onPointerCancel={() => (swipe.current = null)}
      >
        {Array.from({ length: k }, (_, slot) => {
          const item = items[view.photos[slot]];
          const at = position(slot);
          return (
            <figure
              key={slot}
              ref={(el) => {
                cards.current[slot] = el;
              }}
              aria-hidden={at === 0 ? undefined : true}
              className="photo-print photo-stack-print"
              style={{ zIndex: k - at, transform: pose(at) }}
            >
              <PrintFace
                href={item.href}
                onTop={at === 0}
                ringClass={ringClass}
                // A swipe that ends on the link must not open it.
                onClick={(e) => {
                  if (swiped.current) e.preventDefault();
                }}
              >
                {/* Always wrapped, video or not, so React never rebuilds the <img> when a print is handed another photo. */}
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element -- files are already resized WebP; next/image would re-optimize them */}
                  <img
                    src={item.src}
                    srcSet={item.srcSet}
                    sizes={PHOTO_SIZES}
                    width={item.width}
                    height={item.height}
                    alt={at === 0 ? item.alt : ""}
                    loading="lazy"
                    draggable={false}
                    style={item.focus ? { objectPosition: item.focus } : undefined}
                  />
                  {item.videoUrl && !reducedMotion ? (
                    <PrintVideo
                      key={item.videoUrl}
                      src={item.videoUrl}
                      onTop={at === 0}
                      near={at === 1}
                      play={videosPlay}
                      loop={!many}
                      focus={item.focus}
                      onEnded={() => setEndedVideo(shownOnTop)}
                      onFailed={() => setFailedVideos((failed) => new Set(failed).add(shownOnTop))}
                    />
                  ) : null}
                </div>
                <figcaption>
                  <span className="text-moss">{item.left}</span>
                  <span>{item.right}</span>
                </figcaption>
              </PrintFace>
            </figure>
          );
        })}
      </div>

      {many && interactive ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={`carousel-btn ${ringClass}`}
            aria-label="Previous photo"
            onClick={() => step(-1, true)}
          >
            <ChevronLeftIcon />
          </button>
          {reducedMotion ? null : (
            <button
              type="button"
              className={`carousel-btn ${ringClass}`}
              aria-label={userPaused ? "Play photos" : "Pause photos"}
              onClick={togglePlay}
            >
              {userPaused ? <PlayIcon /> : <PauseIcon />}
            </button>
          )}
          <button type="button" className={`carousel-btn ${ringClass}`} aria-label="Next photo" onClick={() => step(1, true)}>
            <ChevronRightIcon />
          </button>
        </div>
      ) : null}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

/**
 * The silent video over a print's cover photo. It starts from the beginning each time its print
 * comes to the front and fades in once it is really playing, so a slow download shows the cover
 * rather than an empty frame. Clicks pass through it to the print (the link, or a shuffle).
 */
function PrintVideo({
  src,
  onTop,
  near,
  play,
  loop,
  focus,
  onEnded,
  onFailed,
}: {
  src: string;
  onTop: boolean;
  /** Next in line: fetch its first details so it can start quickly. */
  near: boolean;
  /** False while paused, off screen or in a background tab. */
  play: boolean;
  loop: boolean;
  focus?: string;
  onEnded: () => void;
  onFailed: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const failed = useRef(onFailed);
  useEffect(() => {
    failed.current = onFailed;
  });

  // Leaving the front: back to the cover photo and the first frame, ready for next time.
  useEffect(() => {
    if (onTop) return;
    const video = ref.current;
    if (!video) return;
    video.pause();
    setStarted(false);
    if (video.readyState > 0) video.currentTime = 0;
  }, [onTop]);

  useEffect(() => {
    const video = ref.current;
    if (!video || !onTop) return;
    if (!play) {
      video.pause();
      return;
    }
    if (video.ended) return;
    video.muted = true;
    // Some phones refuse to start a video by themselves (low power mode); the cover photo stays.
    video.play().catch(() => failed.current());
  }, [onTop, play]);

  return (
    <video
      ref={ref}
      src={src}
      muted
      playsInline
      loop={loop}
      preload={onTop ? "auto" : near ? "metadata" : "none"}
      aria-hidden="true"
      tabIndex={-1}
      disablePictureInPicture
      onPlaying={() => setStarted(true)}
      onEnded={onEnded}
      onError={onFailed}
      className={`photo-print-video ${started && onTop ? "opacity-100" : "opacity-0"}`}
      style={focus ? { objectPosition: focus } : undefined}
    />
  );
}

/**
 * The inside of one print: a link when it has somewhere to go (its name is the photo's alt text
 * plus the caption), otherwise just the photo and caption. The link stays in place when the print
 * leaves the top, only switched off (out of the tab order, and clicks fall through to the stack so
 * they shuffle): swapping the link wrapper in and out made React rebuild the <img>, and on a real
 * connection the rebuilt photo flashed an empty frame at the end of every move (owner, 2026-11-20).
 */
function PrintFace({
  href,
  onTop,
  ringClass,
  onClick,
  children,
}: {
  href?: string;
  onTop: boolean;
  ringClass: string;
  onClick: (e: MouseEvent<HTMLAnchorElement>) => void;
  children: ReactNode;
}) {
  if (!href) return <>{children}</>;
  return (
    <Link
      href={href}
      draggable={false}
      onClick={onClick}
      tabIndex={onTop ? undefined : -1}
      prefetch={onTop ? undefined : false}
      className={`block ${onTop ? "" : "pointer-events-none"} ${ringClass}`}
    >
      {children}
    </Link>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, PlayIcon } from "@/components/icons";
import { ProductImage } from "@/components/product-image";
import { mediaNoun } from "@/lib/catalog/alt";
import type { CatalogImage } from "@/lib/catalog/types";
import { aspectRatio, neighbourIndexes, stepIndex, swipeStep } from "./media-logic";
import { useReducedMotion } from "./use-reduced-motion";

/** The picture is shown as wide as the screen allows, so the browser may pick any of the stored sizes. */
const VIEWER_SIZES = "100vw";

const chip =
  "focus-night flex items-center justify-center rounded-full bg-warm-white/90 text-olive-night hover:bg-warm-white";

/**
 * The larger view of a product photo or video: a native modal <dialog> (so the page behind is dimmed
 * and inert, focus stays inside, Escape closes it, and focus goes back to what opened it). It is not
 * the browser's Fullscreen API. Mount it only while it is open. Close, Escape and a click on the
 * dimmed area all close it; arrow keys, the side buttons and a sideways swipe move between items.
 */
export function MediaViewer({
  images,
  labels,
  index,
  onIndexChange,
  onClose,
}: {
  images: CatalogImage[];
  /** Description of each item (what describeImage gives), same order as `images`. */
  labels: string[];
  index: number;
  onIndexChange: (index: number) => void;
  /** Called after the dialog has closed, however it was closed. */
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const many = images.length > 1;
  const image = images[index];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  // The page behind must not scroll. Hiding the scrollbar would shift the page, so keep its width.
  useEffect(() => {
    const root = document.documentElement;
    const before = { overflow: root.style.overflow, paddingRight: root.style.paddingRight };
    const scrollbar = window.innerWidth - root.clientWidth;
    root.style.overflow = "hidden";
    if (scrollbar > 0) root.style.paddingRight = `${scrollbar}px`;
    return () => {
      root.style.overflow = before.overflow;
      root.style.paddingRight = before.paddingRight;
    };
  }, []);

  // Warm up the neighbours' big pictures so stepping to them is instant; no other item loads.
  useEffect(() => {
    for (const i of neighbourIndexes(index, images.length)) {
      const next = images[i];
      if (next.videoUrl) continue;
      const preload = new Image();
      preload.sizes = VIEWER_SIZES;
      preload.srcset = `${next.url400} 400w, ${next.url800} 800w, ${next.url1600} 1600w`;
      preload.src = next.url800;
    }
  }, [index, images]);

  function close() {
    dialogRef.current?.close();
  }

  function step(delta: 1 | -1) {
    onIndexChange(stepIndex(index, images.length, delta));
  }

  if (!image) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-label="Larger view"
      onClose={onClose}
      onKeyDown={(e) => {
        if (!many) return;
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          step(-1);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          step(1);
        }
      }}
      className="media-viewer"
    >
      {/* First in the order, so it is the control that gets focus when the viewer opens. */}
      <button
        type="button"
        onClick={close}
        className={`${chip} absolute right-3 top-3 z-10 h-11 gap-2 px-4 text-small font-medium sm:right-5 sm:top-5`}
        style={{ marginTop: "env(safe-area-inset-top)", marginRight: "env(safe-area-inset-right)" }}
      >
        <CloseIcon size={18} />
        Close
      </button>

      <div
        className="viewer-stage"
        // Anything on the stage that is not the picture or video is the dimmed area.
        onClick={(e) => {
          if (e.target === e.currentTarget && !swiped.current) close();
          swiped.current = false;
        }}
        onPointerDown={(e) => {
          if (e.pointerType === "touch") swipeStart.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          const start = swipeStart.current;
          swipeStart.current = null;
          if (!start || !many) return;
          const delta = swipeStep(e.clientX - start.x, e.clientY - start.y);
          if (delta) {
            swiped.current = true;
            step(delta);
          }
        }}
        onPointerCancel={() => {
          swipeStart.current = null;
        }}
      >
        <div key={image.id} className="viewer-box" style={{ "--ar": aspectRatio(image) } as React.CSSProperties}>
          {image.videoUrl ? (
            <ViewerVideo image={image} />
          ) : (
            <ProductImage
              image={image}
              sizes={VIEWER_SIZES}
              priority
              alt={labels[index]}
              className="h-full w-full object-contain"
            />
          )}
        </div>
      </div>

      {many ? (
        <>
          <p
            className="label-caps absolute left-4 top-[22px] z-10 rounded-full bg-warm-white/90 px-3 py-1 text-olive-night sm:left-6 sm:top-[30px]"
            style={{ marginTop: "env(safe-area-inset-top)", marginLeft: "env(safe-area-inset-left)" }}
            aria-hidden="true"
          >
            {index + 1} of {images.length}
          </p>
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label={`Previous ${mediaNoun(images)}`}
            className={`${chip} absolute left-2 top-1/2 z-10 h-11 w-11 -translate-y-1/2 sm:left-5`}
            style={{ marginLeft: "env(safe-area-inset-left)" }}
          >
            <ChevronLeftIcon size={22} />
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            aria-label={`Next ${mediaNoun(images)}`}
            className={`${chip} absolute right-2 top-1/2 z-10 h-11 w-11 -translate-y-1/2 sm:right-5`}
            style={{ marginRight: "env(safe-area-inset-right)" }}
          >
            <ChevronRightIcon size={22} />
          </button>
        </>
      ) : null}

      <p className="sr-only" aria-live="polite">
        {/* The label already says "Video: ..." for a video, so the position is a bare count. */}
        {many ? `${index + 1} of ${images.length}: ` : ""}
        {labels[index]}
      </p>
    </dialog>
  );
}

/**
 * A video in the viewer: plays by itself (muted, looping) unless the visitor asked for less motion,
 * and a click or tap anywhere on it pauses or resumes it. No native controls: they carry a volume
 * slider and the browser's own fullscreen.
 */
function ViewerVideo({ image }: { image: CatalogImage }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(reduced);
  // Counts taps, so a quick second tap restarts the brief pause/play glyph.
  const [flash, setFlash] = useState(0);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    if (!reduced) video.play().catch(() => setPaused(true));
    return () => video.pause();
  }, [reduced]);

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(0), 800);
    return () => window.clearTimeout(timer);
  }, [flash]);

  function toggle() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play().catch(() => setPaused(true));
    else video.pause();
    setFlash((n) => n + 1);
  }

  return (
    <>
      <video
        ref={videoRef}
        src={image.videoUrl ?? undefined}
        poster={image.url800}
        muted
        loop
        playsInline
        preload={reduced ? "none" : "auto"}
        aria-hidden="true"
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        className="h-full w-full object-contain"
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={paused ? "Play video" : "Pause video"}
        className="focus-night absolute inset-0 flex cursor-pointer items-center justify-center"
      >
        {/* Shown while paused, and for a moment after a tap resumes it, so the click visibly did something. */}
        {paused || flash ? (
          <span
            key={flash}
            className={`pointer-events-none flex h-16 w-16 items-center justify-center rounded-full bg-olive-night/70 text-warm-white ${
              paused ? "" : "viewer-glyph"
            }`}
            aria-hidden="true"
          >
            <PlayIcon size={28} />
          </span>
        ) : null}
      </button>
    </>
  );
}

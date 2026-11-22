"use client";

import { useEffect, useRef, useState } from "react";
import { ExpandIcon, PauseIcon, PlayIcon } from "@/components/icons";
import { ProductImage } from "@/components/product-image";
import { describeImage, mediaNoun, positionLabel } from "@/lib/catalog/alt";
import type { CatalogImage, CatalogVariant } from "@/lib/catalog/types";
import { shouldPlayVideo } from "./media-logic";
import { MediaViewer } from "./media-viewer";
import { useReducedMotion } from "./use-reduced-motion";

/**
 * Desktop: the first photo large, the rest in a 2-up grid below it. Phones: one swipeable row
 * that snaps to each photo, with a position count and dots underneath. Same markup for both.
 * Previous and next buttons (phones) scroll the row, so it works without a touch screen.
 * Give it a `key` that changes with the color so the row scrolls back to the start.
 *
 * Every photo and video is one big target that opens the larger view (media-viewer.tsx); the small
 * corner icon only hints at that. Videos play by themselves, silently, while on screen, and have
 * their own pause button.
 */
export function ProductGallery({
  images,
  productName,
  variants,
}: {
  images: CatalogImage[];
  productName: string;
  /** To tell which color a photo shows, for photos with no description of their own. */
  variants: CatalogVariant[];
}) {
  const trackRef = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(0);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const many = images.length > 1;
  const noun = mediaNoun(images);
  const labels = images.map((image, index) =>
    describeImage(image, {
      productName,
      color: variants.find((v) => v.id === image.variantId)?.color,
      position: { index, total: images.length },
    }),
  );

  function handleScroll() {
    const track = trackRef.current;
    if (!track) return;
    let best = 0;
    let bestDistance = Infinity;
    Array.from(track.children).forEach((child, index) => {
      const distance = Math.abs((child as HTMLElement).offsetLeft - track.scrollLeft);
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    });
    setActive(best);
  }

  function goTo(index: number) {
    const track = trackRef.current;
    const target = track?.children[Math.max(0, Math.min(images.length - 1, index))] as HTMLElement | undefined;
    if (!track || !target) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.scrollTo({ left: target.offsetLeft, behavior: calm ? "auto" : "smooth" });
  }

  if (images.length === 0) {
    return <div className="photo-frame aspect-4/5" aria-hidden="true" />;
  }

  return (
    <div>
      <ul
        ref={trackRef}
        onScroll={many ? handleScroll : undefined}
        aria-label="Product images"
        className="relative flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain [scrollbar-width:none] lg:grid lg:grid-cols-2 lg:gap-4 lg:overflow-visible [&::-webkit-scrollbar]:hidden"
      >
        {images.map((image, index) => (
          <li
            key={image.id}
            className={`shrink-0 snap-start lg:w-auto ${many ? "w-[86%]" : "w-full"} ${
              index === 0 ? "lg:col-span-2" : ""
            }`}
          >
            <GalleryTile
              image={image}
              label={labels[index]}
              sizes={index === 0 ? "(min-width: 1024px) 58vw, 86vw" : "(min-width: 1024px) 29vw, 86vw"}
              priority={index === 0}
              viewerOpen={viewerIndex !== null}
              onOpen={() => setViewerIndex(index)}
            />
          </li>
        ))}
      </ul>
      {many ? (
        <div className="mt-4 flex items-center justify-between lg:hidden">
          <p className="label-caps" aria-live="polite">
            {positionLabel(images, active)}
          </p>
          <div className="flex gap-1.5" aria-hidden="true">
            {images.map((image, index) => (
              <span
                key={image.id}
                className={`h-1.5 w-1.5 rounded-full ${index === active ? "bg-olive" : "bg-sage"}`}
              />
            ))}
          </div>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => {
                if (active > 0) goTo(active - 1);
              }}
              // aria-disabled, not disabled: pressing Next onto the last photo must not drop focus.
              aria-disabled={active === 0}
              aria-label={`Previous ${noun}`}
              className="flex h-11 w-11 items-center justify-center text-moss aria-disabled:opacity-40"
            >
              <span aria-hidden="true">&#8592;</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (active < images.length - 1) goTo(active + 1);
              }}
              aria-disabled={active === images.length - 1}
              aria-label={`Next ${noun}`}
              className="flex h-11 w-11 items-center justify-center text-moss aria-disabled:opacity-40"
            >
              <span aria-hidden="true">&#8594;</span>
            </button>
          </div>
        </div>
      ) : null}
      {viewerIndex !== null ? (
        <MediaViewer
          images={images}
          labels={labels}
          index={viewerIndex}
          onIndexChange={setViewerIndex}
          onClose={() => setViewerIndex(null)}
        />
      ) : null}
    </div>
  );
}

/** The small calm chip in a corner that hints "this opens larger" (a soft light chip, legible on any photo). */
const hintChip =
  "pointer-events-none absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-warm-white/80 text-olive-night backdrop-blur-sm";

/** The open-the-viewer target covering a whole tile. The icon in it is only a hint. */
function OpenButton({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`View larger: ${label}`}
      className="absolute inset-0 block cursor-zoom-in focus-visible:-outline-offset-4"
    >
      <span className={hintChip} aria-hidden="true">
        <ExpandIcon size={16} />
      </span>
    </button>
  );
}

function GalleryTile({
  image,
  label,
  sizes,
  priority,
  viewerOpen,
  onOpen,
}: {
  image: CatalogImage;
  label: string;
  sizes: string;
  priority: boolean;
  viewerOpen: boolean;
  onOpen: () => void;
}) {
  if (image.videoUrl) {
    return (
      <GalleryVideoTile
        image={image}
        label={label}
        sizes={sizes}
        priority={priority}
        viewerOpen={viewerOpen}
        onOpen={onOpen}
      />
    );
  }
  return (
    <div className="relative aspect-4/5 overflow-hidden bg-photo">
      <ProductImage image={image} sizes={sizes} priority={priority} alt={label} className="h-full w-full object-cover" />
      <OpenButton label={label} onOpen={onOpen} />
    </div>
  );
}

/**
 * A video tile. The cover picture sits underneath as a normal image (so the first tile is still the
 * page's LCP picture and loads with priority); the silent video fades in over it once it plays.
 * It plays only while at least a third of it is on screen (this also covers the slides a phone has
 * scrolled past), never while the larger view is open, and not at all by itself with reduced motion.
 */
function GalleryVideoTile({
  image,
  label,
  sizes,
  priority,
  viewerOpen,
  onOpen,
}: {
  image: CatalogImage;
  label: string;
  sizes: string;
  priority: boolean;
  viewerOpen: boolean;
  onOpen: () => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const reduced = useReducedMotion();
  const [visible, setVisible] = useState(false);
  const [userChoice, setUserChoice] = useState<"play" | "pause" | null>(null);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.35 });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const wantPlay = shouldPlayVideo({ visible, reducedMotion: reduced, userChoice, viewerOpen });
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    if (wantPlay) video.play().catch(() => {});
    else video.pause();
  }, [wantPlay]);

  function toggle() {
    const video = videoRef.current;
    if (!video) return;
    if (playing) {
      setUserChoice("pause");
      video.pause();
    } else {
      setUserChoice("play");
      // They can see the button, so enough of the tile is on screen; the observer may not have caught up.
      setVisible(true);
      // Straight from the click: some browsers refuse a play() that is not.
      video.play().catch(() => {});
    }
  }

  return (
    <div ref={frameRef} className="relative aspect-4/5 overflow-hidden bg-photo">
      <ProductImage image={image} sizes={sizes} priority={priority} alt="" className="h-full w-full object-cover" />
      <video
        ref={videoRef}
        src={image.videoUrl ?? undefined}
        poster={image.url800}
        muted
        loop
        playsInline
        preload={reduced ? "none" : "metadata"}
        aria-hidden="true"
        tabIndex={-1}
        onPlaying={() => {
          setPlaying(true);
          setStarted(true);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        className={`absolute inset-0 h-full w-full object-cover ${started ? "opacity-100" : "opacity-0"}`}
      />
      <OpenButton label={label} onOpen={onOpen} />
      {/* A sibling of the open button, so pressing it never opens the viewer. 44px square to touch. */}
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause video" : "Play video"}
        className="absolute bottom-1 left-1 z-10 flex h-11 w-11 items-center justify-center focus-visible:-outline-offset-2"
      >
        <span
          className="pointer-events-none flex h-8 w-8 items-center justify-center rounded-full bg-warm-white/80 text-olive-night backdrop-blur-sm"
          aria-hidden="true"
        >
          {playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
        </span>
      </button>
    </div>
  );
}

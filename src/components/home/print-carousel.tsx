"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon, PauseIcon, PlayIcon } from "@/components/icons";
import { Price } from "@/components/price";
import { ProductImage } from "@/components/product-image";
import { formatPriceShort } from "@/lib/catalog/format";
import { isOnSale, type PricePoint } from "@/lib/catalog/price";
import type { PrintSummary } from "@/lib/catalog/types";
import { goTo, initialPos, mounted, settle } from "./carousel-layers";

/** How long each photo stays, and how far a finger has to travel sideways to count as a swipe. */
const SLIDE_MS = 4500;
const SWIPE_PX = 40;
const SIZES = "(min-width: 1280px) 600px, (min-width: 1024px) 45vw, 100vw";
/** Stacking for each layer (index 0 = a photo kept in the page but not shown), one per MAX_LAYERS. */
const LAYER_Z = ["z-0", "z-[1]", "z-[2]", "z-[3]", "z-[4]"];

/** "From $91.80, was $108" for the polite announcement. */
function priceWords(point: PricePoint): string {
  const now = `From ${formatPriceShort(point.priceCents)}`;
  return isOnSale(point) ? `${now}, was ${formatPriceShort(point.compareAtCents!)}` : now;
}

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function subscribeVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}
const tabIsVisible = () => document.visibilityState !== "hidden";

const noSubscription = () => () => {};

/**
 * One print band: the print's name (`intro`, drawn by the server), the price of the cut on show, a
 * row of chips for the cuts it comes in, and a photo that flips through every photo of the print,
 * one cut after the other. The chip of the cut on show is marked; hovering or focusing a chip
 * jumps to that cut (focus announces it politely, hovering does not). The price follows the photo (each cut has its own lowest price); it is never
 * announced during autoplay, only when previous or next is pressed or a chip is focused. Without JavaScript the price
 * is the first photo's cut, which is what the photo shows.
 *
 * It plays by itself only while it is on screen, the tab is showing, and nobody is hovering,
 * focused inside it or has paused it; with reduced motion it never plays by itself. Without
 * JavaScript, the page shows the first photo and the chips are plain links. Only the photo on show,
 * the next one and the one just left are in the page, so a print with 16 photos loads two. Every
 * change fades the new photo in over the old one (see carousel-layers.ts).
 */
export function PrintCarousel({
  print,
  intro,
  imageFirst,
  chipClass,
  ringClass,
  priceClass,
  salePriceClass,
  stagger,
}: {
  print: PrintSummary;
  /** The heading, drawn by the server. */
  intro: ReactNode;
  /** From lg up, the photo goes on the left. */
  imageFirst: boolean;
  chipClass: string;
  ringClass: string;
  /** The price line's colour classes, for a full price and for a sale price (a pill on the Olive band). */
  priceClass: string;
  salePriceClass: string;
  /** Extra wait (ms) before the first change, so the bands do not all flip together. */
  stagger: number;
}) {
  const { slides } = print;
  const count = slides.length;
  const many = count > 1;

  const [pos, setPos] = useState(initialPos);
  const { index } = pos;
  const [userPaused, setUserPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  // Pressing Play while hovering or focused wins over the hold, until the pointer and focus leave.
  const [resumed, setResumed] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
  const tabVisible = useSyncExternalStore(subscribeVisibility, tabIsVisible, () => true);
  // The buttons only do something once the page has loaded, so they are not in the server's HTML.
  const interactive = useSyncExternalStore(noSubscription, () => true, () => false);

  const stageRef = useRef<HTMLDivElement>(null);
  const firstChange = useRef(true);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);

  const held = (hovered || focused) && !resumed;
  const running = many && !reducedMotion && !userPaused && !held && onScreen && tabVisible;

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), { threshold: 0.2 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!running) return;
    const wait = SLIDE_MS + (firstChange.current ? stagger : 0);
    firstChange.current = false;
    const timer = setTimeout(() => {
      setAnnouncement("");
      setPos((p) => goTo(p, (p.index + 1) % count, false));
    }, wait);
    return () => clearTimeout(timer);
  }, [running, index, count, stagger]);

  const slide = slides[index];
  const slidePrice = (i: number) => slides[i].from ?? print.from;
  const price = slide ? slidePrice(index) : print.from;
  const activeAudience = slide?.audience?.slug;

  function step(delta: number) {
    const next = (index + delta + count) % count;
    setPos((p) => goTo(p, next, reducedMotion));
    const label = slides[next].audience?.label;
    const price = slidePrice(next);
    setAnnouncement(`Photo ${next + 1} of ${count}${label ? `, ${label}` : ""}${price ? `, ${priceWords(price)}` : ""}`);
  }

  function showAudience(slug: string, announce: boolean) {
    if (activeAudience === slug) return;
    const first = slides.findIndex((s) => s.audience?.slug === slug);
    if (first < 0) return;
    setPos((p) => goTo(p, first, reducedMotion));
    // Only keyboard focus announces (hovering is silent), so a screen-reader user hears which cut is on show.
    if (announce) {
      const label = slides[first].audience?.label;
      const price = slidePrice(first);
      setAnnouncement(`Showing ${label}${price ? `, ${priceWords(price)}` : ""}`);
    }
  }

  function setHover(value: boolean) {
    setHovered(value);
    if (!value && !focused) setResumed(false);
  }
  function setFocus(value: boolean) {
    setFocused(value);
    if (!value && !hovered) setResumed(false);
  }
  // Pause while the mouse is over, or keyboard focus is inside, the photo or the chips.
  const hold = {
    onPointerEnter: (e: PointerEvent) => {
      if (e.pointerType === "mouse") setHover(true);
    },
    onPointerLeave: () => setHover(false),
    onFocus: () => setFocus(true),
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false);
    },
  };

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
    swipe.current = many && e.pointerType !== "mouse" && !(e.target as Element).closest("button") ? { x: e.clientX, y: e.clientY } : null;
  }
  function swipeEnd(e: PointerEvent) {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > 1.5 * Math.abs(dy)) {
      swiped.current = true;
      step(dx < 0 ? 1 : -1);
    }
  }

  const photoHref = slide?.audience
    ? `/collections/${slide.audience.slug}?print=${print.slug}`
    : `/collections/all?print=${print.slug}`;
  const photoName = slide?.audience ? `Shop ${print.name} for ${slide.audience.label}` : `Shop ${print.name}`;
  const shown = mounted(pos, count);
  const frame = `aspect-[4/5] lg:aspect-square ${imageFirst ? "lg:order-1" : ""}`;

  return (
    <div className="container-page grid items-center gap-10 py-16 lg:grid-cols-2 lg:gap-20 lg:py-24">
      <div className={imageFirst ? "lg:order-2" : ""}>
        {intro}
        {price ? (
          // The line's height is reserved (the pill is the tallest it gets), so nothing jumps
          // when a cut with a sale price follows one without.
          <div className="mt-4 min-h-[38px]">
            <p className={`text-lead ${isOnSale(price) ? salePriceClass : priceClass}`}>
              <Price point={price} from format={formatPriceShort} />
            </p>
          </div>
        ) : null}
        {print.audiences.length > 0 ? (
          <ul aria-label={`${print.name} comes in`} className="mt-8 flex flex-wrap gap-2.5" {...hold}>
            {print.audiences.map((a) => (
              <li key={a.slug}>
                <Link
                  href={`/collections/${a.slug}?print=${print.slug}`}
                  aria-current={activeAudience === a.slug ? "true" : undefined}
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse") showAudience(a.slug, false);
                  }}
                  onFocus={() => showAudience(a.slug, true)}
                  className={`${chipClass} ${ringClass}`}
                >
                  {a.label}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {slide ? (
        <div
          ref={stageRef}
          className={`relative touch-pan-y overflow-hidden bg-photo ${frame}`}
          {...hold}
          onPointerDown={swipeStart}
          onPointerUp={swipeEnd}
          onPointerCancel={() => (swipe.current = null)}
        >
          <Link
            href={photoHref}
            aria-label={photoName}
            draggable={false}
            onClick={(e) => {
              if (swiped.current) e.preventDefault();
            }}
            // The photos are its only children, in the order of `shown`.
            onTransitionEnd={(e) => {
              if (e.propertyName !== "opacity") return;
              const at = Array.prototype.indexOf.call(e.currentTarget.children, e.target);
              if (at >= 0) setPos((p) => settle(p, shown[at]));
            }}
            // isolate: the photos' stacking order stays inside the link, under the buttons.
            className="absolute inset-0 block isolate"
          >
            {shown.map((i) => {
              const at = pos.layers.findIndex((l) => l.i === i);
              const layer = pos.layers[at];
              const visible = layer !== undefined && !layer.leaving;
              return (
                <ProductImage
                  key={i}
                  image={slides[i].image}
                  alt=""
                  sizes={SIZES}
                  className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-(--motion-photo) motion-reduce:transition-none ${
                    LAYER_Z[at + 1]
                  } ${visible ? "opacity-100" : "opacity-0"} ${
                    // A photo added after load starts from transparent, so it fades in like the rest.
                    layer?.fresh ? "starting:opacity-0" : ""
                  }`}
                />
              );
            })}
          </Link>
          {many && interactive ? (
            <div className="absolute bottom-3 right-3 flex gap-2">
              <button type="button" className="carousel-btn" aria-label="Previous photo" onClick={() => step(-1)}>
                <ChevronLeftIcon />
              </button>
              {reducedMotion ? null : (
                <button
                  type="button"
                  className="carousel-btn"
                  aria-label={userPaused ? "Play photos" : "Pause photos"}
                  onClick={togglePlay}
                >
                  {userPaused ? <PlayIcon /> : <PauseIcon />}
                </button>
              )}
              <button type="button" className="carousel-btn" aria-label="Next photo" onClick={() => step(1)}>
                <ChevronRightIcon />
              </button>
            </div>
          ) : null}
          <p role="status" className="sr-only">
            {announcement}
          </p>
        </div>
      ) : (
        <Link
          href={`/collections/all?print=${print.slug}`}
          tabIndex={-1}
          aria-hidden="true"
          className={`photo-frame block ${frame}`}
        />
      )}
    </div>
  );
}

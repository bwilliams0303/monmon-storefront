"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { Price } from "@/components/price";
import { PhotoStack, type StackHandle, type StackItem } from "@/components/stack/photo-stack";
import { formatPriceShort } from "@/lib/catalog/format";
import { isOnSale, type PricePoint } from "@/lib/catalog/price";
import type { PrintSlide, PrintSummary } from "@/lib/catalog/types";

/** "From $91.80, was $108" for the polite announcement. */
function priceWords(point: PricePoint): string {
  const now = `From ${formatPriceShort(point.priceCents)}`;
  return isOnSale(point) ? `${now}, was ${formatPriceShort(point.compareAtCents!)}` : now;
}

/** "Kids set" under a photo (the dog photo is a bandana). */
function cutCaption(slide: PrintSlide): string {
  const audience = slide.audience;
  if (!audience) return "";
  return audience.slug === "dog" ? "Dog bandana" : `${audience.label} set`;
}

/**
 * One print band: the print's name (`intro`, drawn by the server), its one-line description, a row
 * of chips for the cuts it comes in, the price of the cut on top, a Shop link, and a stack of photo
 * prints that shuffles through every photo of the print, one cut after the other (PhotoStack). The
 * chip of the cut on top is marked; hovering or focusing a chip brings that cut's first photo to
 * the front (focus announces it politely, hovering does not) and holds the autoplay meanwhile. The
 * price follows the photo on top (each cut has its own lowest price); it is never announced during
 * autoplay, only when previous or next is pressed or a chip is focused. Without JavaScript the
 * price is the first photo's cut, which is the print on top.
 */
export function PrintCarousel({
  print,
  intro,
  imageFirst,
  chipClass,
  ringClass,
  priceClass,
  salePriceClass,
  textClass,
  ctaClass,
  stagger,
}: {
  print: PrintSummary;
  /** The heading, drawn by the server. */
  intro: ReactNode;
  /** From lg up, the stack goes on the left. */
  imageFirst: boolean;
  chipClass: string;
  ringClass: string;
  /** The price line's colour classes, for a full price and for a sale price (a pill on the Olive band). */
  priceClass: string;
  salePriceClass: string;
  /** The description's colour. */
  textClass: string;
  /** The Shop link's button class. */
  ctaClass: string;
  /** Extra wait (ms) before the first change, so the bands do not all flip together. */
  stagger: number;
}) {
  const { slides } = print;
  const count = slides.length;
  const [index, setIndex] = useState(0);
  const [chipsHeld, setChipsHeld] = useState(false);
  const stack = useRef<StackHandle>(null);

  const items: StackItem[] = useMemo(
    () =>
      slides.map((slide, i) => ({
        key: String(i),
        src: slide.image.url800,
        srcSet: `${slide.image.url400} 400w, ${slide.image.url800} 800w, ${slide.image.url1600} 1600w`,
        width: slide.image.width,
        height: slide.image.height,
        alt: slide.image.alt,
        videoUrl: slide.image.videoUrl ?? undefined,
        left: cutCaption(slide),
        right: print.name,
        href: slide.href || undefined,
      })),
    [slides, print.name],
  );

  const slidePrice = (i: number) => slides[i].from ?? print.from;
  const slide = slides[index];
  const price = slide ? slidePrice(index) : print.from;
  const activeAudience = slide?.audience?.slug;

  function describe(i: number) {
    const label = slides[i].audience?.label;
    const p = slidePrice(i);
    return `Photo ${i + 1} of ${count}${label ? `, ${label}` : ""}${p ? `, ${priceWords(p)}` : ""}`;
  }

  function showAudience(slug: string, announce: boolean) {
    if (activeAudience === slug) return;
    const first = slides.findIndex((s) => s.audience?.slug === slug);
    if (first < 0) return;
    const label = slides[first].audience?.label;
    const p = slidePrice(first);
    // Only keyboard focus announces (hovering is silent), so a screen-reader user hears which cut is on top.
    stack.current?.goTo(first, announce ? `Showing ${label}${p ? `, ${priceWords(p)}` : ""}` : undefined);
  }

  // Hold the autoplay while the mouse is over, or keyboard focus is inside, the chips.
  const hold = {
    onPointerEnter: (e: PointerEvent) => {
      if (e.pointerType === "mouse") setChipsHeld(true);
    },
    onPointerLeave: () => setChipsHeld(false),
    onFocus: () => setChipsHeld(true),
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setChipsHeld(false);
    },
  };

  const href = `/collections/all?print=${print.slug}`;

  return (
    <div className="container-page grid items-center gap-10 py-16 lg:grid-cols-2 lg:gap-20 lg:py-24">
      {/* Words on the left hug the middle (shrink to their widest line, pushed right), so the gap to the
          photos matches the bands where the photos come first. */}
      <div className={imageFirst ? "lg:order-2" : "lg:justify-self-end"}>
        {intro}
        {print.description ? <p className={`mt-4 max-w-[30em] text-body ${textClass}`}>{print.description}</p> : null}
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
        {price ? (
          // The line's height is reserved (the pill is the tallest it gets), so nothing jumps
          // when a cut with a sale price follows one without.
          <div className="mt-6 min-h-[38px]">
            <p className={`text-lead ${isOnSale(price) ? salePriceClass : priceClass}`}>
              <Price point={price} from format={formatPriceShort} />
            </p>
          </div>
        ) : null}
        <Link href={href} className={`${ctaClass} ${ringClass} mt-6`}>
          Shop {print.name}
        </Link>
      </div>

      {count > 0 ? (
        <div className={imageFirst ? "lg:order-1" : ""}>
          <PhotoStack
            ref={stack}
            items={items}
            label={`${print.name} photos`}
            describe={describe}
            held={chipsHeld}
            stagger={stagger}
            ringClass={ringClass}
            onTopChange={setIndex}
          />
        </div>
      ) : (
        <div className={`photo-frame block aspect-[4/5] lg:aspect-square ${imageFirst ? "lg:order-1" : ""}`} aria-hidden="true" />
      )}
    </div>
  );
}

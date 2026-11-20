"use client";

import Link from "next/link";
import { useEffect, useState, type FocusEvent } from "react";
import { ChevronLeftIcon, ChevronRightIcon, PauseIcon, PlayIcon } from "@/components/icons";
import type { Announcement } from "@/lib/announcements";
import { useReducedMotion, useTabVisible } from "@/lib/hooks/motion";

/** How long each message stays before it fades to the next. */
const SHOW_MS = 5000;

const linkClass =
  "focus-night inline-block py-1 underline-offset-[3px] hover:underline focus-visible:underline";
const buttonClass =
  "focus-night inline-flex h-11 w-11 items-center justify-center text-warm-white hover:text-on-olive-muted";

/**
 * The messages inside the bar, one visible at a time. Every message sits in the same grid cell, so
 * the cell is as tall as the tallest one and the sticky header never jumps when it changes; the
 * others are faded out (opacity only) and inert, so they can't be tabbed to or read.
 *
 * It advances by itself every 5 seconds, except while the mouse is over the bar, keyboard focus is
 * inside it, the visitor paused it, or the tab is in the background; with reduced motion it never
 * advances by itself. The previous and next buttons always work. A polite live region reads the
 * message out only after one of those buttons is pressed, never during autoplay. Without
 * JavaScript the first message shows and is a normal link.
 */
export function AnnouncementRotator({ messages }: { messages: Announcement[] }) {
  const count = messages.length;
  const many = count > 1;
  const [index, setIndex] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  // Pressing Play while hovering or focused wins over the hold, until the pointer and focus leave.
  const [resumed, setResumed] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const reducedMotion = useReducedMotion();
  const tabVisible = useTabVisible();

  // The list can shrink between renders (the sale ending); never point past its end.
  const current = index % count;
  const held = (hovered || focused) && !resumed;
  const running = many && !reducedMotion && !userPaused && !held && tabVisible;

  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => {
      setAnnouncement("");
      setIndex((current + 1) % count);
    }, SHOW_MS);
    return () => clearTimeout(timer);
  }, [running, current, count]);

  function step(delta: number) {
    const next = (current + delta + count) % count;
    setIndex(next);
    setAnnouncement(messages[next].lead ? `${messages[next].lead} ${messages[next].text}` : messages[next].text);
  }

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

  return (
    <div
      className="mx-auto grid max-w-[1400px] grid-cols-[1fr_auto] items-center gap-x-1 pl-4 pr-1 sm:grid-cols-[132px_1fr_132px] sm:px-4"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHover(true);
      }}
      onPointerLeave={() => setHover(false)}
      // Only keyboard focus holds it: a mouse click on a button must not leave it held after the pointer goes.
      onFocus={(e: FocusEvent<HTMLElement>) => {
        if (e.target.matches(":focus-visible")) setFocus(true);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false);
      }}
    >
      <div aria-hidden="true" className="hidden sm:block" />
      <div className="grid min-h-11 place-items-center text-center text-[13px] leading-[18px] sm:text-[14px] sm:leading-5">
        {messages.map((m, i) => {
          const active = i === current;
          const plain = m.prefetch === false || m.href.startsWith("#");
          return (
            <p
              key={m.id}
              // Reduced motion: the swap is instant.
              // The old message fades out first, then the new one fades in, so the two never overlap.
              className={`col-start-1 row-start-1 transition-opacity motion-reduce:transition-none ${
                active ? "opacity-100 duration-300 delay-[260ms]" : "opacity-0 duration-[250ms] delay-0"
              }`}
              aria-hidden={active ? undefined : true}
              inert={!active}
              data-active={active ? "true" : "false"}
            >
              {m.lead ? <span>{m.lead} </span> : null}
              {plain ? (
                <a href={m.href} className={linkClass}>
                  {m.text}
                </a>
              ) : (
                <Link href={m.href} className={linkClass}>
                  {m.text}
                </Link>
              )}
            </p>
          );
        })}
      </div>
      {many ? (
        <div className="flex items-center justify-self-end">
          <button
            type="button"
            className={`${buttonClass} max-sm:hidden`}
            aria-label="Previous announcement"
            onClick={() => step(-1)}
          >
            <ChevronLeftIcon size={16} />
          </button>
          {reducedMotion ? null : (
            <button
              type="button"
              className={buttonClass}
              aria-label={userPaused ? "Play announcements" : "Pause announcements"}
              onClick={togglePlay}
            >
              {userPaused ? <PlayIcon size={16} /> : <PauseIcon size={16} />}
            </button>
          )}
          <button type="button" className={buttonClass} aria-label="Next announcement" onClick={() => step(1)}>
            <ChevronRightIcon size={16} />
          </button>
        </div>
      ) : (
        <div aria-hidden="true" className="hidden sm:block" />
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  PHONE_QUERY,
  REDUCED_MOTION_QUERY,
  heroVideoMode,
  heroVideoSources,
  type HeroVideoMode,
} from "@/lib/hero-video/sources";
import type { HeroVideoUrls } from "@/lib/hero-video/urls";

/**
 * The hero's background video, added only after the page has loaded in the browser (the server
 * renders the poster <img> underneath, so the poster is the first paint and nothing moves when the
 * video arrives). Not rendered at all with reduced motion, so no video bytes are fetched.
 */

function subscribe(onChange: () => void): () => void {
  const queries = [matchMedia(REDUCED_MOTION_QUERY), matchMedia(PHONE_QUERY)];
  for (const q of queries) q.addEventListener("change", onChange);
  return () => {
    for (const q of queries) q.removeEventListener("change", onChange);
  };
}

function getMode(): HeroVideoMode {
  return heroVideoMode({
    reducedMotion: matchMedia(REDUCED_MOTION_QUERY).matches,
    phone: matchMedia(PHONE_QUERY).matches,
  });
}

const getServerMode = (): HeroVideoMode => "none";

export function HeroVideoPlayer({ urls, poster }: { urls: HeroVideoUrls; poster: string }) {
  const mode = useSyncExternalStore(subscribe, getMode, getServerMode);
  if (mode === "none") return null;
  // Keyed by mode so a window resized across the phone breakpoint loads the right file.
  return <Player key={mode} mode={mode} urls={urls} poster={poster} />;
}

function Player({ mode, urls, poster }: { mode: HeroVideoMode; urls: HeroVideoUrls; poster: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);

  // React does not always write the `muted` attribute, and autoplay needs the property.
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = true;
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting));
    observer.observe(video);
    const onVisibility = () => setTabVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // Play while the hero is on screen, the tab is showing and the visitor has not paused it.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (onScreen && tabVisible && !userPaused) {
      video.play().catch(() => {
        // Autoplay can be refused (e.g. battery saver). The poster stays; the button can still start it.
      });
    } else {
      video.pause();
    }
  }, [onScreen, tabVisible, userPaused]);

  const sources = heroVideoSources(mode, urls);

  return (
    <>
      <video
        ref={videoRef}
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        poster={poster}
        aria-hidden="true"
        tabIndex={-1}
        onPlaying={() => setPlaying(true)}
        className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-700 motion-reduce:transition-none ${
          playing ? "opacity-100" : "opacity-0"
        }`}
      >
        {sources.map((source) => (
          <source key={source.src} src={source.src} type={source.type} />
        ))}
      </video>
      <button
        type="button"
        onClick={() => setUserPaused((paused) => !paused)}
        aria-label={userPaused ? "Play background video" : "Pause background video"}
        className="absolute right-4 top-4 z-10 flex size-11 items-center justify-center rounded-full bg-olive-night/80 text-warm-white transition-colors hover:bg-olive-night focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lemon md:bottom-8 md:right-8 md:top-auto"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false">
          {userPaused ? <path d="M4 2.5v11l9-5.5z" /> : <path d="M3.5 2h3.5v12H3.5zM9 2h3.5v12H9z" />}
        </svg>
      </button>
    </>
  );
}

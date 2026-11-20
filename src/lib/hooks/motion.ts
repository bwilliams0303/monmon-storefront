"use client";

import { useSyncExternalStore } from "react";

/**
 * Shared by the things that move by themselves (the home print carousel, the announcement
 * rotator): whether the visitor asked for reduced motion, and whether the tab is showing.
 * Both read the browser through useSyncExternalStore, so the server and the first client render
 * agree (no reduced motion, tab visible) and the real value takes over right after hydration.
 */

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

/** True while the visitor's system asks for reduced motion. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
}

/** True while this browser tab is showing (false when it is in the background). */
export function useTabVisible(): boolean {
  return useSyncExternalStore(subscribeVisibility, tabIsVisible, () => true);
}

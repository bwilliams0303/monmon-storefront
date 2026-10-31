"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { WELCOME_POPUP_STORAGE_KEY as STORAGE_KEY } from "@/lib/welcome/popup-storage";

/** Pages where an offer would be in the way: account, order and checkout steps, sign-in, contact, admin. */
const HIDDEN_ON = ["/admin", "/auth", "/checkout", "/account", "/cart", "/contact"];

const SHOW_AFTER_MS = 4000;
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

function isHidden(pathname: string) {
  return HIDDEN_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** True while the visitor has dismissed or used the popup in the last 14 days. Storage may throw (private windows, blocked data). */
function snoozed(): boolean {
  try {
    const at = Number(window.localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < SNOOZE_MS;
  } catch {
    return false;
  }
}

function snooze() {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(Date.now()));
  } catch {
    // Without storage it simply comes back on the next page load.
  }
}

/**
 * A small non-modal dialog that slides up from the bottom centre about 4 seconds after load.
 * Rendered only for signed-out visitors (see welcome-offer.tsx). Focus is not moved or trapped;
 * Escape and the close button dismiss it. The slide respects prefers-reduced-motion (globals.css).
 */
export function WelcomePopup({ percentOff }: { percentOff: number }) {
  const pathname = usePathname();
  const [ready, setReady] = useState(false);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!snoozed()) setReady(true);
    }, SHOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const visible = ready && !closed && !isHidden(pathname);

  const dismiss = useCallback(() => {
    snooze();
    setClosed(true);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [visible, dismiss]);

  if (!visible) return null;

  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-40 flex justify-center">
      <div
        role="dialog"
        aria-labelledby="welcome-offer-title"
        data-testid="welcome-offer"
        className="welcome-pop pointer-events-auto relative w-full max-w-[400px] rounded border border-line-strong bg-cream p-6 pr-12 shadow-[0_10px_30px_rgba(73,81,63,0.18)]"
      >
        <button
          type="button"
          onClick={dismiss}
          aria-label="Close"
          className="absolute right-1 top-1 inline-flex h-11 w-11 items-center justify-center text-[24px] leading-none text-moss hover:text-olive"
        >
          <span aria-hidden="true">&times;</span>
        </button>
        <p id="welcome-offer-title" className="heading-serif text-[24px] leading-[30px]">
          Create an account with us to get {percentOff}% off of your first order!
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link href="/auth/login" onClick={snooze} prefetch={false} className="btn-primary">
            Create an account
          </Link>
          <button type="button" onClick={dismiss} className="link-caps inline-flex min-h-[44px] items-center">
            Maybe later
          </button>
        </div>
        <p className="mt-3 text-[13px] leading-5 text-stone">
          One-time code for new accounts, which also get our emails (unsubscribe any time). See our{" "}
          <Link href="/policies/terms" className="underline underline-offset-2">
            Terms
          </Link>
          .
        </p>
      </div>
    </div>
  );
}

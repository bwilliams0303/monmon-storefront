"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { WELCOME_POPUP_STORAGE_KEY as STORAGE_KEY } from "@/lib/welcome/popup-storage";

/** Pages where an offer would be in the way: account, order and checkout steps, sign-in, contact, admin. */
const HIDDEN_ON = ["/admin", "/auth", "/checkout", "/account", "/cart", "/contact"];

const SHOW_AFTER_MS = 4000;
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

/** Where both the popup and the banner send people. A plain link: /auth/login must not be prefetched. */
const SIGN_UP_HREF = "/auth/login";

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
 * The account offer, for signed-out visitors only (see welcome-offer.tsx), rendered at the top of
 * the page just under the announcement bar.
 *
 * - About 4 seconds after load it opens as a modal in the centre of the screen over a dimmed page
 *   (a native <dialog> with showModal(), so focus moves into it, the page behind is inert, and
 *   Escape closes it).
 * - Closing it (the X, "Maybe later", Escape or a click on the dimmed page) snoozes the popup for
 *   14 days and leaves a slim banner at the top of every page instead, linking to sign-up.
 * - The animations respect prefers-reduced-motion (globals.css).
 */
export function WelcomePopup({ percentOff }: { percentOff: number }) {
  const pathname = usePathname();
  const [state, setState] = useState<"waiting" | "popup" | "banner">("waiting");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const hidden = isHidden(pathname);
  const offer = `Create an account to get ${percentOff}% off your next order.`;

  // Storage is only readable in the browser, so the server and the first render show nothing; a
  // snoozed visitor gets the banner right after, everyone else the popup after the delay.
  useEffect(() => {
    const isSnoozed = snoozed();
    const timer = window.setTimeout(() => setState(isSnoozed ? "banner" : "popup"), isSnoozed ? 0 : SHOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const dismiss = useCallback(() => {
    snooze();
    // Close the dialog before React removes it: a native close puts keyboard focus back where it was
    // when the popup opened; removing an open dialog would drop focus to the top of the page.
    dialogRef.current?.close();
    setState("banner");
  }, []);

  const popupOpen = state === "popup" && !hidden;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (popupOpen && !dialog.open) dialog.showModal();
    if (!popupOpen && dialog.open) dialog.close();
  }, [popupOpen]);

  if (hidden || state === "waiting") return null;

  if (state === "banner") {
    // A labelled region, like the announcement bar above it, so every bit of the page sits in a landmark.
    return (
      <div role="region" aria-label="Account offer">
        <a
          href={SIGN_UP_HREF}
          data-testid="welcome-banner"
          className="block bg-lemon-soft px-4 py-2.5 text-center text-[13px] font-medium leading-5 text-moss underline-offset-[3px] hover:underline"
        >
          {offer}
        </a>
      </div>
    );
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="welcome-offer-title"
      data-testid="welcome-offer"
      // Escape: close our way, so the visitor gets the banner (and the popup stays snoozed).
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      // A click outside the card lands on the <dialog> itself (it fills the screen), so it closes too.
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
      className="welcome-modal m-0 h-full max-h-none w-full max-w-none border-0 bg-transparent p-4 text-moss open:flex open:items-center open:justify-center"
    >
      <div className="welcome-pop relative w-full max-w-[520px] rounded border border-line-strong bg-cream px-6 pb-8 pt-12 text-center sm:px-12 sm:pb-10 sm:pt-14">
        <button
          type="button"
          onClick={dismiss}
          aria-label="Close"
          className="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center text-[28px] leading-none text-moss hover:text-olive"
        >
          <span aria-hidden="true">&times;</span>
        </button>
        <h2 id="welcome-offer-title" className="heading-serif text-[32px] leading-[38px] sm:text-[38px] sm:leading-[44px]">
          {offer}
        </h2>
        <div className="mt-8 flex flex-col items-center gap-3">
          <a
            href={SIGN_UP_HREF}
            onClick={snooze}
            className="btn-primary min-h-[56px] w-full max-w-[340px] text-[17px] font-medium tracking-[0.06em]"
          >
            Create an account
          </a>
          <button type="button" onClick={dismiss} className="link-caps inline-flex min-h-[44px] items-center">
            Maybe later
          </button>
        </div>
        <p className="mt-4 text-[13px] leading-5 text-stone">
          One-time code for new accounts, which also get our emails (unsubscribe any time). See our{" "}
          <Link href="/policies/terms" className="underline underline-offset-2">
            Terms
          </Link>
          .
        </p>
      </div>
    </dialog>
  );
}

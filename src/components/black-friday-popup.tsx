"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BLACK_FRIDAY_POPUP_STORAGE_KEY as STORAGE_KEY } from "@/lib/black-friday";

/** Pages where an offer would be in the way (the same list as the account popup). */
const HIDDEN_ON = ["/admin", "/auth", "/checkout", "/account", "/cart", "/contact"];

const SHOW_AFTER_MS = 4000;
const COPIED_FOR_MS = 2500;
const SHOP_HREF = "/collections/all";

function isHidden(pathname: string) {
  return HIDDEN_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** True once the visitor has closed the popup: it stays away for the rest of the sale. Storage may throw (private windows). */
function dismissed(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

function remember() {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(Date.now()));
  } catch {
    // Without storage it simply comes back on the next page load.
  }
}

function Snowflake() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7" />
      <path d="m9.5 3.5 2.5 2.5 2.5-2.5M9.5 20.5l2.5-2.5 2.5 2.5M2.8 10.4l3.4-.9-.9-3.4M21.2 13.6l-3.4.9.9 3.4M2.8 13.6l3.4.9-.9 3.4M21.2 10.4l-3.4-.9.9-3.4" />
    </svg>
  );
}

function Pine() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2 7.5 8h2.2L6 13h2.4L4.5 18.5h15L15.6 13H18l-3.7-5h2.2L12 2ZM12 18.5V22" />
    </svg>
  );
}

/**
 * The Black Friday sale popup, for every visitor (see site-popup.tsx).
 *
 * It behaves like the account popup it replaces for the week: about 4 seconds after load it opens as
 * a native modal <dialog> over a dimmed page; the X, "Maybe later", Escape, a click on the dimmed
 * page or "Shop the sale" close it, and it then stays away for the rest of the sale. The fade
 * respects prefers-reduced-motion (the .welcome-modal rules in globals.css).
 */
export function BlackFridayPopup({ code, percentOff, endsLabel }: { code: string; percentOff: number; endsLabel: string }) {
  const pathname = usePathname();
  const [state, setState] = useState<"waiting" | "popup" | "closed">("waiting");
  const [copied, setCopied] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const hidden = isHidden(pathname);

  useEffect(() => {
    if (dismissed()) return;
    const timer = window.setTimeout(() => setState("popup"), SHOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const dismiss = useCallback(() => {
    remember();
    // Close the dialog before React removes it, so keyboard focus goes back where it was.
    dialogRef.current?.close();
    setState("closed");
  }, []);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      // No clipboard access: the code is on screen to type.
    }
  }, [code]);

  const popupOpen = state === "popup" && !hidden;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (popupOpen && !dialog.open) dialog.showModal();
    if (!popupOpen && dialog.open) dialog.close();
  }, [popupOpen]);

  if (hidden || state !== "popup") return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="black-friday-title"
      data-testid="black-friday-popup"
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
      <div className="welcome-pop relative max-h-full w-full max-w-[480px] overflow-y-auto rounded border border-line-strong bg-cream text-center">
        <div className="bg-olive-night px-6 pb-7 pt-9">
          <button
            type="button"
            onClick={dismiss}
            aria-label="Close"
            className="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center text-[28px] leading-none text-on-olive-muted hover:text-on-olive"
          >
            <span aria-hidden="true">&times;</span>
          </button>
          <div aria-hidden="true" className="flex items-center justify-center gap-4 text-lemon">
            <Snowflake />
            <Pine />
            <Snowflake />
          </div>
          <h2 id="black-friday-title" className="mt-3 font-display text-[40px] font-semibold leading-[1.05] text-on-olive sm:text-[46px]">
            Black Friday Sale!
          </h2>
          <div aria-hidden="true" className="mx-auto mt-4 w-28 border-t border-on-olive-line" />
        </div>
        <div className="px-6 pb-8 pt-7 sm:px-10">
          {/* lining-nums: the display face's default figures dip below the line; these sit level with the capitals. */}
          <p className="font-display text-[76px] font-semibold lining-nums leading-[0.95] text-christmas-red sm:text-[92px]">
            {percentOff}% OFF
          </p>
          <p className="mt-4 text-[17px]">all items when you use the code</p>
          <div className="mt-4 inline-flex items-stretch rounded border-[1.5px] border-dashed border-christmas-red bg-warm-white">
            <span className="px-4 py-2.5 text-[24px] font-medium leading-8 tracking-[0.16em] text-olive-night">{code}</span>
            <button
              type="button"
              onClick={copy}
              className="link-caps inline-flex min-h-11 min-w-[84px] items-center justify-center border-l border-line-strong px-3"
            >
              <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
          <div className="mt-7 flex flex-col items-center gap-3">
            <Link
              href={SHOP_HREF}
              onClick={dismiss}
              className="btn-primary min-h-14 w-full max-w-[340px] text-[17px] font-medium tracking-[0.06em]"
            >
              Shop the sale
            </Link>
            <button type="button" onClick={dismiss} className="link-caps inline-flex min-h-11 items-center">
              Maybe later
            </button>
          </div>
          <p className="mt-3 text-[13px] leading-5 text-stone">Enter the code in your cart. Ends {endsLabel}.</p>
        </div>
      </div>
    </dialog>
  );
}

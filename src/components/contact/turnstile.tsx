"use client";

import { useEffect, useRef, useState } from "react";

type TurnstileApi = {
  render(
    element: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
};

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const api = () => (window as unknown as { turnstile?: TurnstileApi }).turnstile;

/**
 * The Cloudflare Turnstile widget. Rendered only when the site has Turnstile keys (the page passes
 * the public site key in). Puts its one-time token in the `cf-turnstile-response` field. Changing
 * `resetSignal` (the form's last result) asks for a fresh token, since each one works once.
 */
export function Turnstile({ siteKey, resetSignal }: { siteKey: string; resetSignal: unknown }) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const [token, setToken] = useState("");

  useEffect(() => {
    let cancelled = false;
    const render = () => {
      const turnstile = api();
      if (cancelled || !container.current || !turnstile || widgetId.current) return;
      widgetId.current = turnstile.render(container.current, {
        sitekey: siteKey,
        callback: setToken,
        "expired-callback": () => setToken(""),
        "error-callback": () => setToken(""),
      });
    };

    let script = document.querySelector<HTMLScriptElement>("script[data-turnstile]");
    if (api()) {
      render();
    } else {
      if (!script) {
        script = document.createElement("script");
        script.src = SCRIPT_SRC;
        script.async = true;
        script.dataset.turnstile = "true";
        document.head.appendChild(script);
      }
      script.addEventListener("load", render);
    }
    return () => {
      cancelled = true;
      script?.removeEventListener("load", render);
      if (widgetId.current) api()?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [siteKey]);

  useEffect(() => {
    if (widgetId.current) {
      api()?.reset(widgetId.current);
      setToken("");
    }
  }, [resetSignal]);

  return (
    <div>
      <div ref={container} />
      <input type="hidden" name="cf-turnstile-response" value={token} readOnly />
    </div>
  );
}

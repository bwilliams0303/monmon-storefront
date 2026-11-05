"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { FullLogo } from "@/components/brand/logo";

const FAILED = "We couldn't sign you up just now. Please try again in a minute.";

type Result = { status: "joined" } | { status: "error"; message: string };

async function join(form: HTMLFormElement): Promise<Result> {
  try {
    const response = await fetch("/api/join", { method: "POST", body: new FormData(form) });
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && "status" in body) {
      if (body.status === "joined") return { status: "joined" };
      if (body.status === "error" && "message" in body && typeof body.message === "string") {
        return { status: "error", message: body.message };
      }
    }
  } catch {
    // A network failure or an answer that is not JSON: say the same thing as any other failure.
  }
  return { status: "error", message: FAILED };
}

/**
 * The whole prelaunch home page (src/app/page.tsx renders it while PRELAUNCH=true): one signup
 * form that posts to /api/join. No links to the shop, prices or sign-in.
 */
export function PrelaunchHome() {
  const [pending, setPending] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  // After the swap, move focus to the heading so keyboard and screen reader users land on it.
  useEffect(() => {
    if (joined) heading.current?.focus();
  }, [joined]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    const result = await join(event.currentTarget);
    setPending(false);
    if (result.status === "joined") setJoined(true);
    else setError(result.message);
  }

  return (
    <section className="flex flex-1 flex-col items-center justify-center px-6 pb-8 pt-10 text-center sm:px-8 sm:pb-10 sm:pt-14">
      <FullLogo preload className="h-auto w-[150px] sm:w-[200px]" />

      <p className="mt-7 text-label uppercase tracking-[0.14em] text-stone sm:mt-10">
        Matching family pajamas, baby to adult
      </p>

      <h1
        ref={heading}
        tabIndex={-1}
        className="heading-serif mt-3 text-[44px] leading-[48px] focus:outline-none sm:mt-4 sm:text-[64px] sm:leading-[68px]"
      >
        {joined ? "You're on the list." : "Thanks for finding us early."}
      </h1>

      <p className="mt-4 max-w-[560px] text-body text-moss sm:mt-5 sm:text-lead">
        {joined
          ? "We'll email you the moment Mon Mon launches. Thanks for being here early."
          : "Join our email list to hear the moment Mon Mon launches, and get exclusive offers you'll only find in your inbox."}
      </p>

      <div role="status" className="sr-only">
        {joined ? "You're on the list." : ""}
      </div>

      {joined ? null : (
        <>
          <form
            method="post"
            action="/api/join"
            noValidate
            onSubmit={onSubmit}
            aria-busy={pending}
            className="relative mt-7 flex w-full max-w-[520px] flex-col gap-2.5 sm:mt-9 sm:flex-row"
          >
            <label htmlFor="join-email" className="sr-only">
              Email address
            </label>
            <input
              id="join-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="Email address"
              readOnly={pending}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "join-error" : undefined}
              className="min-h-12 w-full min-w-0 flex-1 rounded border border-sage bg-cream px-4 text-[16px] text-moss placeholder:text-stone sm:text-[15px]"
            />
            {/* Honeypot: people never see or fill it, bots usually do. */}
            <input
              name="company"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className="absolute -left-[10000px] h-px w-px overflow-hidden opacity-0"
            />
            <button
              type="submit"
              disabled={pending}
              className="min-h-12 cursor-pointer rounded bg-olive px-7 text-[14px] text-warm-white transition-colors hover:bg-moss disabled:cursor-not-allowed disabled:opacity-70"
            >
              {pending ? "Joining…" : "Join the list"}
            </button>
          </form>

          <p id="join-error" role="alert" className={error ? "mt-3 max-w-[520px] text-small text-moss" : "sr-only"}>
            {error}
          </p>

          <p className="mt-3.5 max-w-[520px] text-small text-stone">
            Emails about our launch, new prints and exclusive offers. Unsubscribe any time. See our{" "}
            <Link href="/policies/privacy" className="underline underline-offset-2 hover:text-olive">
              Privacy policy
            </Link>
            .
          </p>
        </>
      )}
    </section>
  );
}

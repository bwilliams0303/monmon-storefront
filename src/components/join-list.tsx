"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActionState } from "react";
import { IDLE, type ActionState } from "@/lib/forms/action-state";
import { joinListAction } from "@/lib/newsletter/actions";

/** Pages that are about an order, an account, a policy or getting help, where a sign-up band would be in the way. */
const HIDDEN_ON = ["/admin", "/cart", "/checkout", "/auth", "/account", "/orders", "/policies", "/contact", "/help"];

/** The About page renders its own inline copy, so the band steps aside there (the ids must stay unique). */
const BAND_HIDDEN_ON = ["/about"];

function isUnder(pathname: string, prefixes: string[]) {
  return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * The Olive "Join the list" band above the footer, on every shopping page. `#join` is its
 * anchor (the announcement bar links to it). The `inline` placement is the same form inside a
 * page's container, for pages that render their own copy.
 */
export function JoinList({
  heading = "Join the list",
  intro = "Be the first to hear about new prints.",
  placement = "band",
}: {
  heading?: string;
  intro?: string;
  placement?: "band" | "inline";
}) {
  const pathname = usePathname();
  const [state, action, pending] = useActionState<ActionState, FormData>(joinListAction, IDLE);
  const inline = placement === "inline";
  if (!inline && (isUnder(pathname, HIDDEN_ON) || isUnder(pathname, BAND_HIDDEN_ON))) return null;

  return (
    <section
      id="join"
      aria-labelledby="join-heading"
      className={`scroll-mt-4 bg-olive text-on-olive${inline ? " mt-16 rounded sm:mt-[104px]" : ""}`}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-x-10 gap-y-7 ${
          inline ? "px-6 py-12 sm:px-12 sm:py-14" : "container-page py-16 sm:py-[72px]"
        }`}
      >
        <div className="flex-[1_1_360px]">
          <h2 id="join-heading" className="font-display text-h2 font-medium text-on-olive">
            {heading}
          </h2>
          <p className="mt-2 text-on-olive-muted">{intro}</p>
        </div>
        <div className="flex-[1_1_420px]">
          {state.status === "success" ? (
            <p role="status" className="text-lead text-on-olive">
              You&apos;re on the list. We&apos;ll write when the next print is ready.
            </p>
          ) : (
            <form action={action} noValidate className="flex flex-wrap gap-2.5">
              <label htmlFor="join-email" className="sr-only">
                Email address
              </label>
              <input
                id="join-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder="Email address"
                aria-invalid={state.status === "error" ? true : undefined}
                aria-describedby={state.status === "error" ? "join-note join-error" : "join-note"}
                className="min-h-12 flex-[1_1_240px] rounded border border-on-olive-line bg-transparent px-4 text-[15px] text-on-olive placeholder:text-on-olive-muted focus-visible:border-on-olive focus-visible:outline-on-olive"
              />
              {/* Honeypot: invisible to people and screen readers; bots fill it in and are ignored. */}
              <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                <label htmlFor="join-company">Company</label>
                <input id="join-company" name="company" type="text" tabIndex={-1} autoComplete="off" />
              </div>
              <button type="submit" disabled={pending} className="btn-light w-full focus-visible:outline-on-olive sm:w-auto">
                {pending ? "Signing up…" : "Sign up"}
              </button>
              {/* Consent line: what they get, how to stop it, where the details are. No pre-ticked boxes. */}
              <p id="join-note" className="w-full text-small text-on-olive-muted">
                Occasional emails about new prints, restocks and market events. Unsubscribe any time. See our{" "}
                <Link href="/policies/privacy" className="underline underline-offset-2 hover:text-on-olive">
                  Privacy policy
                </Link>
                .
              </p>
              {state.status === "error" ? (
                <p id="join-error" role="alert" className="w-full text-small text-on-olive">
                  {state.message}
                </p>
              ) : null}
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

"use server";

import { headers } from "next/headers";
import { reportError } from "@/lib/monitoring";
import { z } from "zod";
import { getDb } from "@/lib/db";
import type { NewsletterSource } from "@/lib/newsletter/klaviyo";
import { subscribe } from "@/lib/newsletter/service";
import { consumeRateLimit, waitText, type RateLimitRule } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/rate-limit/client-ip";

export type JoinListState =
  | { status: "idle" }
  | { status: "joined" }
  | { status: "error"; message: string };

/** Per IP. Plenty for a shared connection (a family signing up), too few for a script. */
const JOIN_LIMIT: RateLimitRule = { limit: 5, windowSeconds: 10 * 60 };

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
const sourceSchema = z.string().max(200).regex(/^\/[^\s?#]*$/);

/** The page the form was on, from the Referer header (path only, no query). Null when unknown. */
async function signupSource(): Promise<string | null> {
  const referer = (await headers()).get("referer");
  if (!referer) return null;
  try {
    const parsed = sourceSchema.safeParse(new URL(referer).pathname);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The consent source Klaviyo records: the About page has its own copy of the form, everything else is the footer band. */
function sourceLabel(path: string | null): NewsletterSource {
  return path === "/about" ? "About page" : "Website footer";
}

/**
 * The join-the-list form (src/components/join-list.tsx). Sends the address to Klaviyo, which keeps the list.
 * A repeat sign-up looks exactly like a first one, so the form can't be used to check who is on the list.
 */
export async function joinList(_prev: JoinListState, formData: FormData): Promise<JoinListState> {
  // Hidden field that only bots fill in. Pretend it worked and send nothing.
  const trap = formData.get("company");
  if (typeof trap === "string" && trap.trim() !== "") return { status: "joined" };

  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) {
    return { status: "error", message: "Enter an email address like name@example.com." };
  }

  try {
    const db = getDb();
    const limit = await consumeRateLimit(db, `newsletter:${await getClientIp()}`, JOIN_LIMIT);
    if (!limit.allowed) {
      return {
        status: "error",
        message: `Too many tries. Wait ${waitText(limit.retryAfterSeconds)} and try again.`,
      };
    }
    await subscribe(db, parsed.data, sourceLabel(await signupSource()));
  } catch (error) {
    reportError(error, { label: "[newsletter] sign-up failed" });
    return { status: "error", message: "We couldn't sign you up just now. Please try again in a minute." };
  }
  return { status: "joined" };
}

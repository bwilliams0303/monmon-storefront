import type { NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { reportError } from "@/lib/monitoring";
import { subscribeToList } from "@/lib/newsletter/klaviyo";
import { consumeRateLimit, waitText } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/rate-limit/client-ip";
import { JOIN_LIMIT } from "@/lib/rate-limit/limits";
import { siteUrl } from "@/lib/site";
import { isPrelaunch } from "@/lib/stage";

/**
 * Prelaunch email list sign-up (src/components/prelaunch). A route handler, not a server action:
 * prelaunch mode refuses every server action (src/proxy.ts). 404 unless PRELAUNCH=true.
 *
 * Answers JSON with no-store: `{ status: "joined" }` or `{ status: "error", message }`. The same
 * success for an address that joined before. A Klaviyo failure is reported through monitoring
 * (status only, never the address) and the visitor sees a generic message, never Klaviyo's.
 */

const MAX_BODY_BYTES = 4096;
const FAILED = "We couldn't sign you up just now. Please try again in a minute.";

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

function json(body: { status: "joined" } | { status: "error"; message: string }, status = 200, headers: HeadersInit = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

function failure(message: string, status: number, headers?: HeadersInit) {
  return json({ status: "error", message }, status, headers);
}

export async function POST(request: NextRequest) {
  if (!isPrelaunch()) {
    return new Response("Not Found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  // Browsers send Origin on every form POST. It must be our own origin; if it is missing, the
  // browser must at least say the request is `same-origin`.
  const origin = request.headers.get("origin");
  const sameOrigin =
    origin !== null
      ? origin === new URL(siteUrl()).origin
      : request.headers.get("sec-fetch-site") === "same-origin";
  if (!sameOrigin) return new Response("Forbidden", { status: 403, headers: { "Cache-Control": "no-store" } });

  const contentType = request.headers.get("content-type") ?? "";
  const isForm = /^(multipart\/form-data|application\/x-www-form-urlencoded)\b/i.test(contentType);
  if (!isForm) return failure(FAILED, 415);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return failure(FAILED, 413);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return failure(FAILED, 400);
  }

  // The hidden "company" field is for bots. Pretend it worked and send nothing.
  const company = form.get("company");
  if (typeof company === "string" && company.trim() !== "") return json({ status: "joined" });

  const parsed = emailSchema.safeParse(form.get("email"));
  if (!parsed.success) return failure("Enter an email address like name@example.com.", 400);
  const email = parsed.data;

  const context = { path: "/api/join", method: "POST", routeType: "route" };
  try {
    const limit = await consumeRateLimit(getDb(), `join:${await getClientIp()}`, JOIN_LIMIT);
    if (!limit.allowed) {
      return failure(`Too many tries. Wait ${waitText(limit.retryAfterSeconds)} and try again.`, 429, {
        "Retry-After": String(limit.retryAfterSeconds),
      });
    }
  } catch (error) {
    // The limiter needs the database. If it is down, still take the sign-up: losing one is worse
    // than an unlimited moment, and Klaviyo has its own limits.
    reportError(error, context);
  }

  try {
    await subscribeToList(email);
  } catch (error) {
    reportError(error, context);
    return failure(FAILED, 503);
  }
  return json({ status: "joined" });
}

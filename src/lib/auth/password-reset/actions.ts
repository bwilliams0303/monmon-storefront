"use server";

import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { redirect } from "next/navigation";
import type { z } from "zod";
import { getDb } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { consumeRateLimit, waitText } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/rate-limit/client-ip";
import { PASSWORD_RESET_IP_LIMIT, PASSWORD_RESET_SUBMIT_IP_LIMIT } from "@/lib/rate-limit/limits";
import { reportError } from "@/lib/monitoring";
import { createCognitoResetAdapter } from "./cognito";
import { forgotSchema, PASSWORD_RULES, resetSchema } from "./schemas";
import { requestPasswordReset, resetPassword, type ResetDeps } from "./service";
import {
  INVALID_CODE_MESSAGE,
  REQUEST_SENT_MESSAGE,
  UNAVAILABLE_MESSAGE,
  type FormState,
} from "./state";

/**
 * Every request takes at least this long, so a reply that sent an email (slower) cannot be told
 * apart from one that did not (account missing or rate limited) by timing.
 */
const MIN_REQUEST_MS = 1500;

function deps(): ResetDeps {
  const e = env();
  return {
    db: getDb(),
    cognito: createCognitoResetAdapter(
      new CognitoIdentityProviderClient({ region: e.AWS_REGION }),
      e.COGNITO_USER_POOL_ID,
    ),
    sendEmail,
    secret: e.PASSWORD_RESET_SECRET,
  };
}

function fieldErrors(error: z.ZodError): NonNullable<FormState["fieldErrors"]> {
  const errors: NonNullable<FormState["fieldErrors"]> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if ((key === "email" || key === "code" || key === "password" || key === "confirm") && !errors[key]) {
      errors[key] = issue.message;
    }
  }
  return errors;
}

/** Forgot-password form: always answers the same way, whether or not the account exists. */
export async function requestPasswordResetAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const started = Date.now();
  const parsed = forgotSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) {
    return { status: "error", fieldErrors: fieldErrors(parsed.error), email: String(formData.get("email") ?? "") };
  }

  try {
    // Per-IP cap on top of the per-email limits. When it trips, nothing is looked up or sent, but the
    // reply below is identical, so the limit cannot be used to tell which emails have accounts.
    const limit = await consumeRateLimit(getDb(), `password-reset:${await getClientIp()}`, PASSWORD_RESET_IP_LIMIT);
    if (limit.allowed) await requestPasswordReset(deps(), { email: parsed.data.email });
  } catch (error) {
    // Swallowed on purpose: an error message would reveal that the account exists.
    reportError(error, { label: "[password-reset] request failed" });
  }

  const wait = MIN_REQUEST_MS - (Date.now() - started);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  return { status: "sent", message: REQUEST_SENT_MESSAGE, email: parsed.data.email };
}

/** Reset form: checks the code, sets the new password, then sends the person to sign in. */
export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const rawEmail = String(formData.get("email") ?? "");
  const parsed = resetSchema.safeParse({
    email: formData.get("email"),
    code: formData.get("code"),
    password: formData.get("password"),
    confirm: formData.get("confirm"),
  });
  if (!parsed.success) {
    return { status: "error", fieldErrors: fieldErrors(parsed.error), email: rawEmail };
  }

  let result;
  try {
    // Per IP, before the code is checked, so a limited request spends no attempt on anyone's code.
    const limit = await consumeRateLimit(
      getDb(),
      `password-reset-submit:${await getClientIp()}`,
      PASSWORD_RESET_SUBMIT_IP_LIMIT,
    );
    if (!limit.allowed) {
      return {
        status: "error",
        message: `Too many attempts. Please try again in ${waitText(limit.retryAfterSeconds)}.`,
        email: parsed.data.email,
      };
    }
    result = await resetPassword(deps(), parsed.data);
  } catch (error) {
    reportError(error, { label: "[password-reset] reset failed" });
    return { status: "error", message: UNAVAILABLE_MESSAGE, email: parsed.data.email };
  }

  if (result.ok) redirect("/auth/login?reset=success");
  switch (result.reason) {
    case "invalid_code":
      return { status: "error", message: INVALID_CODE_MESSAGE, email: parsed.data.email };
    case "password_policy":
      return { status: "error", fieldErrors: { password: PASSWORD_RULES }, email: parsed.data.email };
    default:
      return { status: "error", message: UNAVAILABLE_MESSAGE, email: parsed.data.email };
  }
}

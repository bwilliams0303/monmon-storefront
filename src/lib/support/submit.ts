import "server-only";
import { getDb } from "@/lib/db";
import { noReplyAddress, sendEmail } from "@/lib/email";
import { supportConfirmationEmail, supportStaffEmail } from "@/lib/email/support";
import { env } from "@/lib/env";
import { emailHash, logSecurityEvent, reportError } from "@/lib/monitoring";
import { consumeRateLimit, hashRateLimitKey, waitText } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/rate-limit/client-ip";
import {
  CONTACT_EMAIL_LIMIT,
  CONTACT_GLOBAL_LIMIT,
  CONTACT_IP_LIMIT,
  parseLimitOverride,
} from "@/lib/rate-limit/limits";
import { chosenFiles, validateAttachments } from "./attachments";
import { captchaConfig, verifyCaptcha } from "./captcha";
import { parseContactFields, type ContactValues } from "./schema";
import { looksLikeSpam } from "./spam";
import type { ContactState } from "./state";
import { checkFormToken, issueFormToken } from "./token";

// The whole contact-form flow, in the order the defences apply (see docs/CONTACT_FORM.md):
// honeypot, form token (time to submit), validation, rate limits, CAPTCHA, spam flag, then the
// staff email, and only after that succeeds, the customer's confirmation.

const GENERIC_ERROR = "We couldn't send your message just now. Please try again in a few minutes.";
const TOKEN_ERROR = "Please try again.";
const TOO_FAST_ERROR = "That was quick! Please check your message and press Send again.";
const CAPTCHA_ERROR = "Please complete the check below the message and press Send again.";
/** Keeps a hostile oversized field from being echoed back in full. */
const ECHO_MAX = 6000;

const text = (formData: FormData, name: string): string => {
  const value = formData.get(name);
  return typeof value === "string" ? value.slice(0, ECHO_MAX) : "";
};

function readValues(formData: FormData): ContactValues {
  return {
    email: text(formData, "email"),
    name: text(formData, "name"),
    topic: text(formData, "topic"),
    order: text(formData, "order"),
    subject: text(formData, "subject"),
    message: text(formData, "message"),
  };
}

/** Where messages go. Deployed stages must set it; local development falls back to a dummy that is only logged. */
function supportInbox(): string | null {
  const configured = env().SUPPORT_INBOX_EMAIL;
  if (configured) return configured;
  return env().APP_STAGE === "development" ? "support@example.invalid" : null;
}

function limitRules() {
  const e = env();
  return {
    ip: parseLimitOverride("CONTACT_LIMIT_PER_IP", e.CONTACT_LIMIT_PER_IP, CONTACT_IP_LIMIT),
    email: parseLimitOverride("CONTACT_LIMIT_PER_EMAIL", e.CONTACT_LIMIT_PER_EMAIL, CONTACT_EMAIL_LIMIT),
    global: parseLimitOverride("CONTACT_LIMIT_GLOBAL", e.CONTACT_LIMIT_GLOBAL, CONTACT_GLOBAL_LIMIT),
  };
}

export async function submitContact(formData: FormData): Promise<ContactState> {
  const values = readValues(formData);
  const submittedToken = text(formData, "formToken");
  const fail = (
    message: string,
    extra: { fieldErrors?: Extract<ContactState, { fieldErrors: unknown }>["fieldErrors"]; token?: string } = {},
  ): ContactState => ({
    status: "error",
    message,
    fieldErrors: extra.fieldErrors ?? {},
    values,
    token: extra.token ?? submittedToken,
  });

  // 1. Honeypot: a hidden field only a bot fills in. Look like a success, send nothing.
  if (text(formData, "website").trim() !== "") {
    logSecurityEvent({ event: "contact_honeypot", reason: "filled" });
    return { status: "sent", email: values.email.trim().slice(0, 254), token: issueFormToken() };
  }

  // 2. Time to submit. A fresh token comes back with every refusal so pressing Send again works.
  const tokenCheck = checkFormToken(submittedToken);
  if (tokenCheck !== "ok") {
    if (tokenCheck === "too_fast") logSecurityEvent({ event: "contact_too_fast", reason: "token_too_young" });
    else logSecurityEvent({ event: "contact_bad_token", reason: tokenCheck });
    return fail(tokenCheck === "too_fast" ? TOO_FAST_ERROR : TOKEN_ERROR, { token: issueFormToken() });
  }

  // 3. Validation.
  const fields = parseContactFields(values);
  const photos = await validateAttachments(chosenFiles(formData.getAll("photos")));
  const fieldErrors = {
    ...(fields.ok ? {} : fields.errors),
    ...(photos.ok ? {} : { photos: photos.message }),
  };
  if (!fields.ok || !photos.ok) {
    return fail("Please fix the highlighted fields and press Send again.", { fieldErrors });
  }
  const data = fields.data;

  const inbox = supportInbox();
  if (!inbox) {
    reportError(new Error("SUPPORT_INBOX_EMAIL is not set"), { label: "[contact] no support inbox configured" });
    return fail(GENERIC_ERROR);
  }

  try {
    // 4. Rate limits. The IP is checked first, then (after the CAPTCHA) the sender's address and the
    // whole site, so a refused request never uses up a budget that belongs to somebody else.
    const rules = limitRules();
    const db = getDb();
    const ip = await getClientIp();
    const wait = (result: { allowed: false; retryAfterSeconds: number }) => waitText(result.retryAfterSeconds);

    const byIp = await consumeRateLimit(db, `contact-ip:${ip}`, rules.ip);
    if (!byIp.allowed) {
      return fail(`You've sent several messages already. Please wait ${wait(byIp)} and try again.`);
    }

    // 5. CAPTCHA (only when Turnstile is configured). If Cloudflare can't be reached the form stays open.
    const captcha = captchaConfig();
    const captchaResult = await verifyCaptcha(captcha, formData.get("cf-turnstile-response"), ip);
    if (captchaResult === "failed") {
      logSecurityEvent({
        event: "captcha_failed",
        clientHash: hashRateLimitKey(`contact-ip:${ip}`, env().PASSWORD_RESET_SECRET),
      });
      return fail(CAPTCHA_ERROR);
    }

    const byEmail = await consumeRateLimit(db, `contact-email:${data.email}`, rules.email);
    if (!byEmail.allowed) {
      return fail(
        `We've already received several messages from this email address. We'll reply as soon as we can; please wait ${wait(byEmail)} before sending another.`,
      );
    }

    const overall = await consumeRateLimit(db, "contact-global", rules.global);
    if (!overall.allowed) {
      return fail(`Our contact form is very busy right now. Please try again in ${wait(overall)}.`);
    }
  } catch (error) {
    reportError(error, { label: "[contact] rate limit or captcha check failed" });
    return fail(GENERIC_ERROR);
  }

  // 6. Spam heuristic: still delivered to staff (marked), but nothing is sent to the sender.
  const flagged = looksLikeSpam(data);

  // 7. Staff email first. Without it nothing else is sent and the person keeps their text.
  try {
    await sendEmail(
      supportStaffEmail(
        {
          ...data,
          attachments: photos.attachments,
          flagged,
          receivedAt: new Date(),
          stage: env().APP_STAGE,
        },
        inbox,
      ),
    );
  } catch (error) {
    reportError(error, { label: `[contact] staff email failed (sender ${emailHash(data.email)})` });
    return fail(GENERIC_ERROR);
  }

  if (!flagged) {
    try {
      await sendEmail(supportConfirmationEmail({
          to: data.email,
          topic: data.topic,
          fromAddress: noReplyAddress(env().SES_FROM_EMAIL),
        }));
    } catch (error) {
      // We have their message; a missing receipt is not worth an error page.
      reportError(error, { label: `[contact] confirmation email failed (sender ${emailHash(data.email)})` });
    }
  }
  return { status: "sent", email: data.email, token: issueFormToken() };
}

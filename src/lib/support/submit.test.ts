import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EmailMessage } from "@/lib/email";

const mocks = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  consumeRateLimit: vi.fn(),
  reportError: vi.fn(),
  logSecurityEvent: vi.fn(),
  verifyCaptcha: vi.fn(),
  captchaConfig: vi.fn(),
  environment: { PASSWORD_RESET_SECRET: "test-password-reset-secret-0123456789" } as Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/env", () => ({ env: () => mocks.environment }));
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  sendEmail: mocks.sendEmail,
}));
vi.mock("@/lib/monitoring", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/monitoring")>()),
  reportError: mocks.reportError,
  logSecurityEvent: mocks.logSecurityEvent,
}));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: mocks.consumeRateLimit,
  hashRateLimitKey: () => "0123456789abcdef",
  waitText: (seconds: number) => `${Math.ceil(seconds / 60)} minutes`,
}));
vi.mock("@/lib/rate-limit/client-ip", () => ({ getClientIp: async () => "203.0.113.9" }));
vi.mock("./captcha", () => ({ captchaConfig: mocks.captchaConfig, verifyCaptcha: mocks.verifyCaptcha }));

import { submitContact } from "./submit";
import { issueFormToken } from "./token";

const { sendEmail, consumeRateLimit, reportError, logSecurityEvent, verifyCaptcha, captchaConfig, environment } = mocks;

const SECRET = "test-password-reset-secret-0123456789";
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

function form(overrides: Record<string, string | File | (string | File)[]> = {}): FormData {
  const data = new FormData();
  const fields: Record<string, string | File | (string | File)[]> = {
    email: "Mom@Example.COM ",
    name: "Pat Lee",
    topic: "shipping",
    order: "1497",
    subject: "Where is my order?",
    message: "It has been two weeks and nothing has arrived yet.",
    formToken: issueFormToken(Date.now() - 10_000),
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) {
    for (const item of Array.isArray(value) ? value : [value]) data.append(key, item);
  }
  return data;
}

const sentTo = () => sendEmail.mock.calls.map((call) => call[0] as EmailMessage);

beforeEach(() => {
  for (const mock of [sendEmail, consumeRateLimit, reportError, logSecurityEvent, verifyCaptcha, captchaConfig]) {
    mock.mockReset();
  }
  for (const key of Object.keys(environment)) delete environment[key];
  Object.assign(environment, {
    APP_STAGE: "production",
    PASSWORD_RESET_SECRET: SECRET,
    SUPPORT_INBOX_EMAIL: "inbox@example.test",
    SES_FROM_EMAIL: "Mon Mon <orders@wearmonmon.com>",
  });
  sendEmail.mockResolvedValue(undefined);
  consumeRateLimit.mockResolvedValue({ allowed: true });
  captchaConfig.mockReturnValue({ provider: "none" });
  verifyCaptcha.mockResolvedValue("passed");
});

describe("a successful message", () => {
  it("emails staff first with Reply-To set to the customer, then sends the confirmation", async () => {
    const result = await submitContact(form());
    expect(result).toMatchObject({ status: "sent", email: "mom@example.com" });

    const [staff, confirmation] = sentTo();
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(staff.to).toBe("inbox@example.test");
    expect(staff.replyTo).toBe("mom@example.com");
    expect(staff.subject).toBe("[Contact · Shipping and delivery] Where is my order?");
    expect(staff.html).toContain("MM-1497");
    expect(confirmation.to).toBe("mom@example.com");
    expect(confirmation.replyTo).toBeUndefined();
    expect(confirmation.from).toEqual({ name: "Mon Mon Support", address: "no-reply@wearmonmon.com" });
    expect(staff.from).toBeUndefined();
    expect(confirmation.subject).toBe("We got your message: Mon Mon");
  });

  it("does not repeat the subject, message or name in the confirmation, or mention the support address", async () => {
    await submitContact(form({ name: "Zed Zebra", subject: "Unique-subject-xyz", message: "Unique-message-body-xyz here." }));
    const confirmation = sentTo()[1];
    for (const body of [confirmation.html, confirmation.text, confirmation.subject]) {
      expect(body).not.toContain("Zed");
      expect(body).not.toContain("Unique-subject-xyz");
      expect(body).not.toContain("Unique-message-body-xyz");
      expect(body).not.toContain("inbox@example.test");
    }
    expect(confirmation.text).toContain("3–5 business days");
    expect(confirmation.text).toContain("Shipping and delivery");
  });

  it("attaches validated photos to the staff email only", async () => {
    const photo = new File([PNG], "../../My Photo!!.HEIC", { type: "image/heic" });
    await submitContact(form({ photos: [photo] }));
    const [staff, confirmation] = sentTo();
    expect(staff.attachments).toHaveLength(1);
    expect(staff.attachments?.[0]).toMatchObject({ filename: "My_Photo.png", contentType: "image/png" });
    expect(staff.html).toContain("1 photo attached");
    expect(confirmation.attachments).toBeUndefined();
  });

  it("prefixes the subject with the stage outside production", async () => {
    environment.APP_STAGE = "staging";
    await submitContact(form());
    expect(sentTo()[0].subject).toBe("[staging] [Contact · Shipping and delivery] Where is my order?");
  });
});

describe("the honeypot", () => {
  it("looks like a success but sends nothing and uses no budget", async () => {
    const result = await submitContact(form({ website: "http://spam.example" }));
    expect(result.status).toBe("sent");
    expect(sendEmail).not.toHaveBeenCalled();
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(logSecurityEvent).toHaveBeenCalledWith(expect.objectContaining({ event: "contact_honeypot" }));
  });
});

describe("the form token", () => {
  it("refuses a submission that came too fast, with a gentle message and a fresh token", async () => {
    const result = await submitContact(form({ formToken: issueFormToken(Date.now() - 500) }));
    expect(result).toMatchObject({ status: "error", message: "That was quick! Please check your message and press Send again." });
    if (result.status === "sent") throw new Error("unexpected");
    expect(result.token).toMatch(/^\d+\.[0-9a-f]{64}$/);
    expect(result.values.subject).toBe("Where is my order?");
    expect(sendEmail).not.toHaveBeenCalled();
    expect(logSecurityEvent).toHaveBeenCalledWith(expect.objectContaining({ event: "contact_too_fast" }));
  });

  it.each([
    ["missing", { formToken: "" }],
    ["forged", { formToken: `${Date.now() - 10_000}.${"a".repeat(64)}` }],
    ["expired", { formToken: issueFormToken(Date.now() - 25 * 60 * 60 * 1000) }],
  ])("refuses a %s token with a generic message and a fresh token", async (_name, override) => {
    const result = await submitContact(form(override));
    expect(result).toMatchObject({ status: "error", message: "Please try again." });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(consumeRateLimit).not.toHaveBeenCalled();
  });
});

describe("validation", () => {
  const failing: [string, Record<string, string>, string][] = [
    ["a missing email", { email: "" }, "email"],
    ["a bad email", { email: "not-an-email" }, "email"],
    ["an overlong name", { name: "n".repeat(101) }, "name"],
    ["no topic", { topic: "" }, "topic"],
    ["an unknown topic", { topic: "hacking" }, "topic"],
    ["a bad order number", { order: "ABC-12" }, "order"],
    ["a too short subject", { subject: "hi" }, "subject"],
    ["a too long subject", { subject: "s".repeat(121) }, "subject"],
    ["a too short message", { message: "short" }, "message"],
    ["a too long message", { message: "m".repeat(5001) }, "message"],
  ];

  it.each(failing)("rejects %s with a field error and keeps the input", async (_name, override, field) => {
    const result = await submitContact(form(override));
    expect(result.status).toBe("error");
    if (result.status === "sent") throw new Error("unexpected");
    expect(result.fieldErrors[field as keyof typeof result.fieldErrors]).toBeTruthy();
    expect(result.values.message).toBe(override.message ?? "It has been two weeks and nothing has arrived yet.");
    expect(sendEmail).not.toHaveBeenCalled();
    expect(consumeRateLimit).not.toHaveBeenCalled();
  });

  it("normalises the order number and strips CR/LF from the subject (header injection)", async () => {
    await submitContact(form({ subject: "Hello\r\nBcc: victim@example.com\nX-Evil: 1", order: "mm-0042" }));
    const staff = sentTo()[0];
    expect(staff.subject).not.toMatch(/[\r\n]/);
    expect(staff.subject).toBe("[Contact · Shipping and delivery] Hello Bcc: victim@example.com X-Evil: 1");
    expect(staff.html).toContain("MM-42");
  });

  it("rejects an unsupported or disguised attachment", async () => {
    const fake = new File([Buffer.from("<script>alert(1)</script>")], "x.png", { type: "image/png" });
    const result = await submitContact(form({ photos: [fake] }));
    expect(result).toMatchObject({ status: "error", fieldErrors: { photos: "Only JPEG, PNG or WebP photos can be attached." } });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("escaping", () => {
  it("escapes HTML in the name and message in the staff email", async () => {
    await submitContact(
      form({ name: "<script>alert(1)</script>", message: "Hi <img src=x onerror=alert(2)>\nsecond line & more" }),
    );
    const staff = sentTo()[0];
    expect(staff.html).not.toContain("<script>");
    expect(staff.html).not.toContain("<img");
    expect(staff.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(staff.html).toContain("&lt;img src=x onerror=alert(2)&gt;<br>second line &amp; more");
  });
});

describe("rate limits", () => {
  function refuse(prefix: string) {
    consumeRateLimit.mockImplementation(async (_db: unknown, key: string) =>
      key.startsWith(prefix) ? { allowed: false, retryAfterSeconds: 1800 } : { allowed: true },
    );
  }
  const keys = () => consumeRateLimit.mock.calls.map((call) => call[1] as string);

  it("uses the defaults: 5/hour per IP, 3/12 hours per email, 60/hour overall", async () => {
    await submitContact(form());
    expect(consumeRateLimit.mock.calls.map((c) => [c[1], c[2]])).toEqual([
      ["contact-ip:203.0.113.9", { limit: 5, windowSeconds: 3600 }],
      ["contact-email:mom@example.com", { limit: 3, windowSeconds: 43200 }],
      ["contact-global", { limit: 60, windowSeconds: 3600 }],
    ]);
  });

  it("refuses a busy IP, says how long to wait, and leaves the email and global budgets alone", async () => {
    refuse("contact-ip:");
    const result = await submitContact(form());
    expect(result).toMatchObject({ status: "error" });
    if (result.status === "sent") throw new Error("unexpected");
    expect(result.message).toContain("30 minutes");
    expect(keys()).toEqual(["contact-ip:203.0.113.9"]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("refuses a busy email address", async () => {
    refuse("contact-email:");
    const result = await submitContact(form());
    if (result.status === "sent") throw new Error("unexpected");
    expect(result.message).toContain("this email address");
    expect(result.message).toContain("30 minutes");
    expect(keys()).toEqual(["contact-ip:203.0.113.9", "contact-email:mom@example.com"]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("refuses when the whole site is over its ceiling", async () => {
    refuse("contact-global");
    const result = await submitContact(form());
    if (result.status === "sent") throw new Error("unexpected");
    expect(result.message).toContain("very busy");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("honours the env overrides and ignores an invalid one", async () => {
    environment.CONTACT_LIMIT_PER_IP = "2/30";
    environment.CONTACT_LIMIT_PER_EMAIL = "nonsense";
    environment.CONTACT_LIMIT_GLOBAL = "10/2000";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await submitContact(form());
    const rules = Object.fromEntries(consumeRateLimit.mock.calls.map((c) => [c[1], c[2]]));
    expect(rules["contact-ip:203.0.113.9"]).toEqual({ limit: 2, windowSeconds: 1800 });
    expect(rules["contact-email:mom@example.com"]).toEqual({ limit: 3, windowSeconds: 43200 });
    expect(rules["contact-global"]).toEqual({ limit: 60, windowSeconds: 3600 });
    warn.mockRestore();
  });
});

describe("the CAPTCHA", () => {
  const turnstile = { provider: "turnstile", siteKey: "site", secretKey: "secret" };

  it("is skipped when off (the verifier is told the provider is none)", async () => {
    await submitContact(form());
    expect(verifyCaptcha).toHaveBeenCalledWith({ provider: "none" }, null, "203.0.113.9");
    expect(sendEmail).toHaveBeenCalled();
  });

  it("passes the widget's token to the verifier when on", async () => {
    captchaConfig.mockReturnValue(turnstile);
    await submitContact(form({ "cf-turnstile-response": "tok123" }));
    expect(verifyCaptcha).toHaveBeenCalledWith(turnstile, "tok123", "203.0.113.9");
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it("asks the person to retry when it fails, logs it, and does not use the email or global budget", async () => {
    captchaConfig.mockReturnValue(turnstile);
    verifyCaptcha.mockResolvedValue("failed");
    const result = await submitContact(form());
    expect(result).toMatchObject({ status: "error", message: expect.stringContaining("check") });
    expect(logSecurityEvent).toHaveBeenCalledWith(expect.objectContaining({ event: "captcha_failed" }));
    expect(consumeRateLimit).toHaveBeenCalledTimes(1);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("lets the message through when the verifier says Cloudflare was unreachable", async () => {
    captchaConfig.mockReturnValue(turnstile);
    verifyCaptcha.mockResolvedValue("unavailable");
    const result = await submitContact(form());
    expect(result.status).toBe("sent");
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });
});

describe("the spam heuristic", () => {
  it("marks the staff email and sends no confirmation when the message has many links", async () => {
    await submitContact(form({ message: "buy http://a.example http://b.example http://c.example http://d.example now" }));
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const staff = sentTo()[0];
    expect(staff.subject.startsWith("[Possible spam] [Contact")).toBe(true);
  });

  it("flags a link in the subject", async () => {
    const result = await submitContact(form({ subject: "Visit www.cheap-pills.com" }));
    expect(result.status).toBe("sent");
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sentTo()[0].subject).toContain("[Possible spam]");
  });

  it("does not flag a normal message with one link", async () => {
    await submitContact(form({ message: "My tracking page https://tools.usps.com/x says delivered, but it was not." }));
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });
});

describe("sending failures", () => {
  it("returns a generic error, keeps the input, reports without the message, and sends no confirmation when the staff email fails", async () => {
    sendEmail.mockRejectedValueOnce(new Error("SES said no for mom@example.com"));
    const result = await submitContact(form());
    expect(result).toMatchObject({
      status: "error",
      message: "We couldn't send your message just now. Please try again in a few minutes.",
      values: { subject: "Where is my order?", message: "It has been two weeks and nothing has arrived yet." },
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledTimes(1);
    const label = (reportError.mock.calls[0][1] as { label: string }).label;
    expect(label).not.toContain("mom@example.com");
    expect(label).not.toContain("two weeks");
  });

  it("still succeeds when only the confirmation fails", async () => {
    sendEmail.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("bounce"));
    const result = await submitContact(form());
    expect(result.status).toBe("sent");
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it("never pretends to succeed in a deployed stage with no support inbox configured", async () => {
    delete environment.SUPPORT_INBOX_EMAIL;
    const result = await submitContact(form());
    expect(result).toMatchObject({ status: "error", message: expect.stringContaining("couldn't send") });
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(consumeRateLimit).not.toHaveBeenCalled();
  });

  it("falls back to a dummy inbox in local development", async () => {
    delete environment.SUPPORT_INBOX_EMAIL;
    environment.APP_STAGE = "development";
    const result = await submitContact(form());
    expect(result.status).toBe("sent");
    expect(sentTo()[0].to).toBe("support@example.invalid");
  });

  it("reports and shows a generic error when the rate limiter itself fails", async () => {
    consumeRateLimit.mockRejectedValue(new Error("db down"));
    const result = await submitContact(form());
    expect(result).toMatchObject({ status: "error", message: expect.stringContaining("couldn't send") });
    expect(reportError).toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ environment: {} as Record<string, unknown> }));
vi.mock("@/lib/env", () => ({ env: () => mocks.environment }));
// The form imports the server action; only its identity matters for rendering.
vi.mock("@/lib/support/actions", () => ({ sendContactMessageAction: async () => ({}) }));

import ContactPage from "./page";

async function render(searchParams: Record<string, string | string[] | undefined> = {}, env: Record<string, unknown> = {}) {
  for (const key of Object.keys(mocks.environment)) delete mocks.environment[key];
  Object.assign(mocks.environment, {
    PASSWORD_RESET_SECRET: "test-password-reset-secret-0123456789",
    SUPPORT_INBOX_EMAIL: "support@example.com",
    ...env,
  });
  return renderToStaticMarkup(await ContactPage({ searchParams: Promise.resolve(searchParams) }));
}

describe("the contact page", () => {
  it("never contains the support address, even when one is configured", async () => {
    const html = await render();
    expect(html).not.toContain("support@");
    expect(html).not.toContain("@wearmonmon.com");
    expect(html).not.toContain("SUPPORT_INBOX");
  });

  it("has a label for every field, the reply-time line, and a fresh form token", async () => {
    const html = await render();
    for (const id of ["email", "name", "topic", "order", "subject", "message", "photos"]) {
      expect(html).toContain(`for="${id}"`);
      expect(html).toMatch(new RegExp(`id="${id}"`));
    }
    expect(html).toContain("We usually reply within 3–5 business days.");
    expect(html).toMatch(/name="formToken"[^>]*value="\d+\.[0-9a-f]{64}"/);
    expect(html).not.toContain("cf-turnstile-response");
  });

  it("prefills the order and topic from valid query values", async () => {
    const html = await render({ order: "MM-1497", topic: "order" });
    expect(html).toMatch(/id="order"[^>]*value="MM-1497"/);
    expect(html).toMatch(/<option value="order" selected="">/);
  });

  it("drops invalid query values and never echoes them", async () => {
    const html = await render({ order: '"><script>alert(1)</script>', topic: "<b>x</b>" });
    expect(html).not.toContain("alert(1)");
    expect(html).not.toContain("<b>x</b>");
    expect(html).not.toMatch(/id="order"[^>]*value="[^"]/);
  });

  it("passes only the public Turnstile site key to the page when both keys are set", async () => {
    const html = await render({}, { TURNSTILE_SITE_KEY: "0xSITEKEY", TURNSTILE_SECRET_KEY: "0xSECRETKEY" });
    expect(html).toContain("cf-turnstile-response");
    expect(html).not.toContain("0xSECRETKEY");
  });
});

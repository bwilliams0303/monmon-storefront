import { safeHttpUrl } from "@/lib/orders/display";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { SITE_NAME, contactUrl, siteUrl } from "@/lib/site";

// The shared look of every email: a branded shell plus small section helpers.
// Email clients are picky: table layout, inline styles only, no external CSS, no scripts.
// Colours are the brand tokens from src/app/globals.css.
//
// Legal note (CAN-SPAM): every email built here is TRANSACTIONAL (order confirmation, shipping,
// cancellation, returns, password codes), so it carries no unsubscribe link: its main purpose is
// the order itself. Keep it that way: order details first, and anything promotional (such as the
// thank-you code) after them and visibly secondary. Any MARKETING email (the "Join the list"
// newsletter, announcements) must NOT use this shell or SES. It must go through a separate
// service, with a working unsubscribe link and our postal address in every message.

export const COLORS = {
  page: "#efeadf", // oat
  card: "#f7f3ea", // cream
  onOlive: "#fbf8f1", // warm white, text on an Olive button
  line: "#d9d1bf", // line-strong
  heading: "#556037", // olive
  text: "#49513f", // moss
  muted: "#6b6550", // stone
  accent: "#eed084", // lemon (fills only, never text)
  accentSoft: "#f4e5c0", // lemon soft
} as const;

const SERIF = "Georgia,'Times New Roman',serif";
export const SANS = "Jost,Helvetica,Arial,sans-serif";

export const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/** One piece of an email, in both formats. Each part is built once and used in both bodies. */
export type Section = { html: string; text: string };

export const EMPTY_SECTION: Section = { html: "", text: "" };

/** Wraps a section's HTML so every section is spaced the same way. */
export function block(inner: string, bottom = 28): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:0 0 ${bottom}px 0;font-family:${SANS};font-size:16px;line-height:26px;color:${COLORS.text};">${inner}</td></tr></table>`;
}

export function heading(title: string): Section {
  return {
    html: block(
      `<h1 style="margin:0;font-family:${SERIF};font-size:32px;line-height:38px;font-weight:500;color:${COLORS.heading};">${escapeHtml(title)}</h1>`,
      12,
    ),
    text: title,
  };
}

export function paragraph(text: string): Section {
  return {
    html: block(`<p style="margin:0;">${escapeHtml(text)}</p>`, 20),
    text,
  };
}

/** A small capital label above a block, like the site's `label-caps`. */
export function labelHtml(label: string): string {
  return `<div style="font-family:${SANS};font-size:12px;line-height:16px;letter-spacing:0.14em;text-transform:uppercase;color:${COLORS.muted};">${escapeHtml(label)}</div>`;
}

/** A button like the site's .btn-primary / .btn-secondary (Outlook ignores the rounded corners). Skipped (empty section) when the link is not http(s). */
export function button(
  label: string,
  url: string | null,
  style: "primary" | "secondary" = "primary",
): Section {
  const href = safeHttpUrl(url);
  if (!href) return EMPTY_SECTION;
  const fill = style === "primary" ? COLORS.heading : "transparent";
  const ink = style === "primary" ? COLORS.onOlive : COLORS.heading;
  return {
    html: block(
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td ${
        style === "primary" ? `bgcolor="${COLORS.heading}" ` : ""
      }style="background:${fill};border:1px solid ${COLORS.heading};border-radius:4px;padding:14px 32px;"><a href="${escapeHtml(href)}" style="font-family:${SANS};font-size:14px;line-height:20px;letter-spacing:0.08em;color:${ink};text-decoration:none;display:inline-block;">${escapeHtml(label)}</a></td></tr></table>`,
      20,
    ),
    text: `${label}: ${href}`,
  };
}

/** A lemon-washed callout (tracking number, one-time code). An empty label shows the value alone. */
export function callout(label: string, value: string, note?: string): Section {
  return {
    html: block(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${COLORS.accentSoft}" style="background:${COLORS.accentSoft};padding:20px 24px;">${label ? labelHtml(label) : ""}<div style="font-family:${SANS};font-size:24px;line-height:32px;letter-spacing:0.04em;color:${COLORS.text};word-break:break-all;margin-top:${label ? 4 : 0}px;">${escapeHtml(value)}</div>${
        note
          ? `<div style="font-family:${SANS};font-size:14px;line-height:22px;color:${COLORS.text};margin-top:4px;">${escapeHtml(note)}</div>`
          : ""
      }</td></tr></table>`,
    ),
    text: [label ? `${label}: ${value}` : value, ...(note ? [note] : [])].join("\n"),
  };
}

/** A labelled block of text lines (address, what happens next). */
export function labelled(label: string, lines: readonly string[]): Section {
  return {
    html: block(
      `${labelHtml(label)}<div style="margin-top:4px;">${lines.map(escapeHtml).join("<br>")}</div>`,
    ),
    text: [`${label}:`, ...lines].join("\n"),
  };
}

/** In every email's footer: replies go nowhere, so point to the contact form (no address is published). */
const NO_REPLY_NOTE = "This address doesn't accept replies. Need help? Use our contact form:";

type ShellInput = {
  /** The subject, also the document title. */
  title: string;
  /** The grey line some inboxes show beside the subject. */
  preheader: string;
  sections: readonly Section[];
};

/** Puts the sections inside the branded page: logo on top, card, small footer. */
export function emailShell({ title, preheader, sections }: ShellInput): {
  html: string;
  text: string;
} {
  const origin = siteUrl();
  const contactFormUrl = contactUrl();
  const privacyUrl = `${origin}/policies/privacy`;
  // Gmail does not draw SVG, so the logo is the PNG, at an absolute URL.
  const logo = `${origin}/brand/mon-mon-logo.png`;
  const parts = sections.filter((section) => section.html || section.text);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:${COLORS.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.page}" style="background:${COLORS.page};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
<tr><td align="center" style="padding:8px 0 24px 0;"><a href="${escapeHtml(origin)}" style="text-decoration:none;"><img src="${escapeHtml(logo)}" alt="${escapeHtml(SITE_NAME)}" width="110" style="display:block;width:110px;height:auto;border:0;"></a></td></tr>
<tr><td bgcolor="${COLORS.card}" style="background:${COLORS.card};border:1px solid ${COLORS.line};padding:32px 28px 4px 28px;">
${parts.map((section) => section.html).join("\n")}
</td></tr>
<tr><td align="center" style="padding:20px 12px 0 12px;font-family:${SANS};font-size:12px;line-height:18px;color:${COLORS.muted};">${escapeHtml(SITE_NAME)}<br>${escapeHtml(BUSINESS_FACTS.legalName)}<br><a href="${escapeHtml(origin)}" style="color:${COLORS.muted};">${escapeHtml(origin.replace(/^https?:\/\//, ""))}</a></td></tr>
<tr><td align="center" style="padding:12px 12px 0 12px;font-family:${SANS};font-size:12px;line-height:18px;color:${COLORS.muted};">${escapeHtml(NO_REPLY_NOTE)} <a href="${escapeHtml(contactFormUrl)}" style="color:${COLORS.muted};">${escapeHtml(contactFormUrl)}</a></td></tr>
<tr><td align="center" style="padding:8px 12px 0 12px;font-family:${SANS};font-size:12px;line-height:18px;color:${COLORS.muted};"><a href="${escapeHtml(privacyUrl)}" style="color:${COLORS.muted};">Privacy policy</a></td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    ...parts.map((section) => section.text).filter(Boolean),
    `--\n${SITE_NAME}\n${BUSINESS_FACTS.legalName}\n${origin}\n\n${NO_REPLY_NOTE} ${contactFormUrl}\n\nPrivacy policy: ${privacyUrl}`,
  ].join("\n\n");

  return { html, text: `${text}\n` };
}

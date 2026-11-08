import { SHIP_FROM } from "@/lib/shipping/config";
import { describe, expect, it } from "vitest";
import type { Order } from "@/lib/db/schema";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { buildEmailPreviews } from "./preview";
import { refundEmail, returnLabelEmail, storeCreditEmail } from "./returns";
import {
  orderApologyEmail,
  orderCanceledEmail,
  orderConfirmationEmail,
  orderShippedEmail,
  orderViewUrl,
  passwordResetCodeEmail,
  type EmailItem,
} from "./templates";

const TOKEN = "5b1f4a0e-8f7a-4c58-9f3a-0d2a4c3b6e11";

const baseOrder = {
  id: 42,
  customerId: null,
  viewToken: TOKEN,
  email: "buyer@example.com",
  paymentStatus: "paid",
  fulfillmentStatus: "unfulfilled",
  subtotalCents: 5000,
  discountCents: 500,
  shippingCents: 800,
  shippingRateName: "Standard",
  taxCents: 300,
  totalCents: 5600,
  labelCarrier: null,
  trackingNumber: null,
  trackingUrl: null,
  createdAt: new Date("2026-10-13T18:00:00Z"),
  shippingAddress: {
    name: 'Pat "The <Buyer>"',
    line1: "123 Fake St",
    city: "Orem",
    state: "UT",
    postalCode: "84057",
    country: "US",
  },
} as unknown as Order;

const items: EmailItem[] = [
  {
    id: 1,
    orderId: 42,
    variantId: 7,
    productName: "Lemon <b>Tee</b>",
    variantLabel: "Black / M",
    sku: "T-1",
    unitPriceCents: 2500,
    quantity: 2,
    discountApplies: true,
    image: { url: "https://cdn.example.com/products/1/a-400.webp", alt: 'Tee "front"' },
  },
  {
    id: 2,
    orderId: 42,
    variantId: null,
    productName: "No photo socks",
    variantLabel: "One size",
    sku: "S-1",
    unitPriceCents: 1000,
    quantity: 1,
    discountApplies: true,
    image: null,
  },
];

const shippedOrder = {
  ...baseOrder,
  fulfillmentStatus: "shipped",
  labelCarrier: "USPS",
  trackingNumber: "9400100000000000000000",
  trackingUrl: "https://tools.usps.com/go/TrackConfirmAction?tLabels=94001&x=1",
} as Order;

describe("order confirmation email", () => {
  const email = orderConfirmationEmail({ order: baseOrder, items });

  it("has the subject, order number, date and a view link in both formats", () => {
    expect(email.to).toBe("buyer@example.com");
    expect(email.subject).toBe("Your Mon Mon order MM-42");
    const link = `http://localhost:3000/orders/${TOKEN}`;
    expect(orderViewUrl(baseOrder)).toBe(link);
    for (const body of [email.html, email.text]) {
      expect(body).toContain("MM-42");
      expect(body).toContain("Oct 13, 2026");
      expect(body).toContain(link);
    }
    expect(email.html).toContain("View your order");
  });

  it("lists every item with its price, and the totals", () => {
    expect(email.html).toContain("$50.00"); // 2 x $25
    expect(email.html).toContain("$10.00"); // the sock
    expect(email.text).toContain("2 x Lemon <b>Tee</b> (Black / M): $50.00");
    for (const body of [email.html, email.text]) {
      expect(body).toContain("-$5.00");
      expect(body).toContain("Shipping (Standard)");
      expect(body).toContain("$56.00");
    }
  });

  it("uses absolute image URLs, and a placeholder box when there is no photo", () => {
    expect(email.html).toContain('src="https://cdn.example.com/products/1/a-400.webp"');
    expect(email.html).toContain('alt="Tee &quot;front&quot;"');
    expect(email.html.match(/<img /g)).toHaveLength(2); // logo + one photo
    expect(email.html).toContain('src="http://localhost:3000/brand/mon-mon-logo.png"');
  });

  it("makes a relative stored image URL absolute", () => {
    const relative = orderConfirmationEmail({
      order: baseOrder,
      items: [{ ...items[0], image: { url: "/seed/tee.webp", alt: "" } }],
    });
    expect(relative.html).toContain('src="http://localhost:3000/seed/tee.webp"');
  });

  it("drops an image whose URL is not http(s)", () => {
    const bad = orderConfirmationEmail({
      order: baseOrder,
      items: [{ ...items[0], image: { url: "javascript:alert(1)", alt: "x" } }],
    });
    expect(bad.html).not.toContain("javascript:");
    expect(bad.html.match(/<img /g)).toHaveLength(1); // only the logo
  });

  it("escapes order data and never emits live markup from it", () => {
    expect(email.html).toContain("Lemon &lt;b&gt;Tee&lt;/b&gt;");
    expect(email.html).not.toContain("<b>Tee</b>");
    expect(email.html).toContain("Pat &quot;The &lt;Buyer&gt;&quot;");
    expect(email.html).not.toContain("<script");
  });

  it("tells the customer the tracking number comes in another email, and shows no tracking number", () => {
    const wording =
      "We will notify you when your tracking number has been issued (this will be in another email)";
    expect(email.text).toContain(wording);
    expect(email.html).toContain(wording);
    expect(email.html).not.toContain("Tracking number");
  });

  it("says how to cancel in plain text, without a cancel link (the View button is the only order link)", () => {
    // Placed at 12:00 PM MDT, so the one-hour window ends at 1:00 PM MDT.
    const guest = "select View your order below, then Cancel order";
    const account = "open your account, choose this order, then select Cancel order";
    expect(email.text).toContain(`Until 1:00 PM MDT you can cancel for a full refund: ${guest}.`);
    expect(email.html).toContain(guest);
    const member = orderConfirmationEmail({ order: { ...baseOrder, customerId: 9 }, items });
    expect(member.text).toContain(`Until 1:00 PM MDT you can cancel for a full refund: ${account}.`);
    expect(member.html).not.toContain("View your order below");
    expect(email.text.indexOf("Changed your mind?")).toBeLessThan(email.text.indexOf("View your order:"));
    for (const body of [email, member]) {
      expect(body.html.match(/<a /g)).toHaveLength(6); // logo, View button, Contact Us button, site footer, footer contact form, privacy policy
      expect(body.text).not.toMatch(/cancel[^\n]*https?:/i);
    }
  });

  it("shows the thank-you code in large type when the order has one", () => {
    const withCode = orderConfirmationEmail({
      order: baseOrder,
      items,
      thankYouCode: {
        code: "THANKS7K2M9XQA",
        percentOff: 10,
        amountOffCents: null,
        activatesAt: new Date("2026-10-13T19:00:00Z"),
        expiresAt: new Date("2026-12-12T19:00:00Z"),
      },
    });
    for (const body of [withCode.html, withCode.text]) {
      expect(body).toContain("THANKS7K2M9XQA");
      expect(body).toContain("10% off your next order");
      expect(body).toContain("One use. It works from 1:00 PM MDT until Dec 12, 2026.");
    }
    expect(withCode.html).toContain("font-size:24px");
    const dollars = orderConfirmationEmail({
      order: baseOrder,
      items,
      thankYouCode: { code: "THANKSAAAAAAAA", percentOff: null, amountOffCents: 500, activatesAt: null, expiresAt: null },
    });
    expect(dollars.text).toContain("$5.00 off your next order");
  });

  it("keeps the email transactional: the thank-you code comes after the order details", () => {
    const withCode = orderConfirmationEmail({
      order: baseOrder,
      items,
      thankYouCode: { code: "THANKSAAAAAAAA", percentOff: 10, amountOffCents: null, activatesAt: null, expiresAt: null },
    });
    const code = withCode.text.indexOf("THANKSAAAAAAAA");
    expect(code).toBeGreaterThan(withCode.text.indexOf("What happens next"));
    expect(code).toBeGreaterThan(withCode.text.indexOf("View your order:"));
    expect(code).toBeGreaterThan(withCode.text.indexOf("Total"));
  });

  it("names the business and links the privacy policy in the footer, with no unsubscribe link", () => {
    for (const body of [email.html, email.text]) {
      expect(body).toContain(BUSINESS_FACTS.legalName);
      expect(body).toContain("/policies/privacy");
      expect(body.toLowerCase()).not.toContain("unsubscribe");
    }
  });

  it("has no code block without a code", () => {
    expect(email.text).not.toContain("thank-you");
    expect(email.html).not.toContain("thank-you");
  });

  it("prefers the JPEG copy of a photo (Outlook desktop cannot show WebP)", () => {
    const jpeg = orderConfirmationEmail({
      order: baseOrder,
      items: [
        { ...items[0], image: { url: "https://cdn.example.com/a-400.webp", alt: "", jpegUrl: "http://localhost:3000/email-images/5.jpg" } },
      ],
    });
    expect(jpeg.html).toContain('src="http://localhost:3000/email-images/5.jpg"');
    expect(jpeg.html).not.toContain(".webp");
  });

  it("is an email-safe document: no scripts, no external stylesheets", () => {
    expect(email.html).not.toMatch(/<script|<link |@import/i);
    expect(email.html).toContain('max-width:600px');
  });

  it("has a plain-text part with the same facts", () => {
    expect(email.text).toContain("Shipping address:");
    expect(email.text).toContain("123 Fake St");
    expect(email.text).not.toContain("<table");
  });
});

describe("order shipped email", () => {
  it("shows the tracking number, the track button and the view link", () => {
    const email = orderShippedEmail({ order: shippedOrder, items });
    expect(email.subject).toBe("Your Mon Mon order MM-42 has shipped");
    for (const body of [email.html, email.text]) {
      expect(body).toContain("9400100000000000000000");
      expect(body).toContain(`/orders/${TOKEN}`);
      expect(body).toContain("USPS");
    }
    expect(email.html).toContain("Track your package");
    expect(email.html).toContain('href="https://tools.usps.com/go/TrackConfirmAction?tLabels=94001&amp;x=1"');
    expect(email.text).toContain(
      "Track your package: https://tools.usps.com/go/TrackConfirmAction?tLabels=94001&x=1",
    );
    expect(email.html).toContain("Lemon &lt;b&gt;Tee&lt;/b&gt;");
  });

  it("shows no tracking section when there is no tracking number or link", () => {
    const email = orderShippedEmail({ order: baseOrder, items });
    expect(email.html).not.toContain("Tracking number");
    expect(email.html).not.toContain("Track your package");
    expect(email.text).not.toContain("Track your package");
  });

  it("drops a tracking link that is not http(s), but keeps the number", () => {
    const email = orderShippedEmail({
      order: { ...shippedOrder, trackingUrl: "javascript:alert(1)" },
      items,
    });
    expect(email.html).not.toContain("javascript:");
    expect(email.text).not.toContain("javascript:");
    expect(email.html).not.toContain("Track your package");
    expect(email.html).toContain("9400100000000000000000");
  });
});

describe("order apology email", () => {
  const email = orderApologyEmail({ order: baseOrder, items });

  it("explains the refund and links to the order", () => {
    expect(email.subject).toBe("Your Mon Mon order MM-42 was refunded");
    for (const body of [email.html, email.text]) {
      expect(body).toContain("sold out");
      expect(body).toContain("$56.00");
      expect(body).toContain(`/orders/${TOKEN}`);
    }
  });
});

describe("password reset email", () => {
  it("is in the branded shell with the code visible", () => {
    const email = passwordResetCodeEmail({ to: "a@example.com", code: "01234567", expiresInMinutes: 15 });
    expect(email.html).toContain("mon-mon-logo.png");
    expect(email.html).toContain("01234567");
    expect(email.html).toContain("<title>Your Mon Mon password reset code</title>");
  });
});

describe("admin email preview", () => {
  it("builds every template from the built-in sample when there are no orders", () => {
    const { previews, source } = buildEmailPreviews(null);
    expect(source).toBe("sample");
    expect(previews.map((p) => p.id)).toEqual([
      "confirmation",
      "canceled",
      "shipped",
      "apology",
      "password-reset",
      "password-reset-google",
    ]);
    const shipped = previews.find((p) => p.id === "shipped")!.email;
    expect(shipped.html).toContain("Tracking number");
  });

  it("uses the given order and fakes tracking only for the shipped preview", () => {
    const { previews, source } = buildEmailPreviews({
      order: baseOrder,
      items: items.map((item) => ({ ...item, image: item.image ?? null })),
    });
    expect(source).toBe("order");
    expect(previews.find((p) => p.id === "confirmation")!.email.html).not.toContain("Tracking number");
    expect(previews.find((p) => p.id === "shipped")!.email.html).toContain("Tracking number");
  });
});

describe("order canceled email", () => {
  const email = orderCanceledEmail({ order: baseOrder, items });

  it("names the order, the refund amount and how long refunds take, and lists the items", () => {
    expect(email.to).toBe("buyer@example.com");
    expect(email.subject).toBe("Your Mon Mon order MM-42 is canceled");
    for (const body of [email.html, email.text]) {
      expect(body).toContain("MM-42");
      expect(body).toContain("$56.00");
      expect(body).toContain("5 to 10 business days");
    }
    expect(email.text).toContain("2 x Lemon <b>Tee</b> (Black / M): $50.00");
  });
});

describe("every email", () => {
  const all = [
    orderConfirmationEmail({ order: baseOrder, items }),
    orderCanceledEmail({ order: baseOrder, items }),
    orderShippedEmail({ order: shippedOrder, items }),
    orderApologyEmail({ order: baseOrder, items }),
    passwordResetCodeEmail({ to: "a@example.com", code: "01234567", expiresInMinutes: 15 }),
  ];

  it("says replies are not read and links to the contact form, in both formats", () => {
    for (const email of all) {
      expect(email.html).toContain("This address doesn&#39;t accept replies. Need help? Use our contact form:");
      expect(email.text).toContain(
        "This address doesn't accept replies. Need help? Use our contact form: http://localhost:3000/contact",
      );
      expect(email.html).toContain('href="http://localhost:3000/contact"');
    }
  });

  it("never contains a mailto link or a support address", () => {
    const withReturns = [
      ...all,
      storeCreditEmail({ order: baseOrder, amountCents: 1000, code: "CREDIT1", source: "return" }),
      refundEmail({ order: baseOrder, amountCents: 1000, includesShipping: false }),
      returnLabelEmail({
        order: baseOrder,
        labelUrl: "https://example.com/label.pdf",
        trackingNumber: "123",
        trackingUrl: "https://example.com/t",
        carrier: "USPS",
      }),
    ];
    for (const email of withReturns) {
      expect(email.html).not.toMatch(/mailto:/i);
      expect(email.text).not.toMatch(/mailto:/i);
      expect(`${email.html}\n${email.text}`).not.toMatch(/[\w.-]+@(?!example\.com)[\w-]+\.[a-z]{2,}/i);
    }
  });

  it("tells the customer to use the Discount code box in the cart, not a promotion code box", () => {
    for (const source of ["return", "leftover"] as const) {
      const email = storeCreditEmail({ order: baseOrder, amountCents: 1000, code: "CREDIT1", source });
      expect(email.text).toContain("Enter it in the Discount code box in your cart, then check out.");
      expect(email.text).not.toMatch(/promotion code/i);
    }
  });

  it("never asks the customer to reply", () => {
    for (const email of all) expect(email.text).not.toMatch(/reply to this|just reply|simply reply/i);
  });
});

describe("return label email", () => {
  const message = returnLabelEmail({
    order: baseOrder,
    labelUrl: "https://example.com/l.pdf",
    trackingNumber: "9201TRACK",
    trackingUrl: null,
    carrier: "USPS",
  });

  it("says the label is prepaid for any approved return, not only our mistakes", () => {
    expect(message.text).toMatch(/prepaid, so you pay nothing/);
    expect(message.text).not.toMatch(/sorry about the problem|our mistake|only for/i);
  });

  it("explains packing, drop-off and what happens once we receive the items", () => {
    expect(message.text).toMatch(/Pack the items/);
    expect(message.text).toMatch(/Drop the package off with USPS/);
    expect(message.text).toMatch(/Wrong size or changed your mind: you get store credit/);
    expect(message.text).toMatch(/Damaged, defective or wrong item: we refund your original card/);
  });

  it("keeps the Contact Us footer and never shows a street address", () => {
    expect(message.text).toContain("/contact?");
    expect(message.text).not.toContain(SHIP_FROM.street1);
    expect(message.html).not.toContain(SHIP_FROM.street1);
  });
});

describe("Need help? Contact Us button", () => {
  const url = "http://localhost:3000/contact?order=MM-42";
  const orderEmails = [
    ["confirmation", orderConfirmationEmail({ order: baseOrder, items })],
    ["shipped", orderShippedEmail({ order: shippedOrder, items })],
    ["canceled", orderCanceledEmail({ order: baseOrder, items })],
    ["apology", orderApologyEmail({ order: baseOrder, items })],
  ] as const;

  it.each(orderEmails)("is in the %s email with the order number filled in", (_name, email) => {
    expect(email.html).toContain("Need help?");
    expect(email.html).toContain(`href="${url}"`);
    expect(email.html).toContain(">Contact Us</a>");
    expect(email.text).toContain(`Need help? Contact us: ${url}`);
  });

  it("is in the returns, refund and store credit emails, with the returns topic", () => {
    const returnsUrl = "http://localhost:3000/contact?topic=returns&order=MM-42";
    for (const email of [
      storeCreditEmail({ order: baseOrder, amountCents: 1000, code: "CREDIT1", source: "return" }),
      refundEmail({ order: baseOrder, amountCents: 1000, includesShipping: true }),
      returnLabelEmail({ order: baseOrder, labelUrl: "https://example.com/l.pdf", trackingNumber: null, trackingUrl: null, carrier: null }),
    ]) {
      expect(email.html).toContain(`href="${escapeAmp(returnsUrl)}"`);
      expect(email.html).toContain(">Contact Us</a>");
      expect(email.text).toContain(`Need help? Contact us: ${returnsUrl}`);
    }
  });

  it("is left out of the password reset email", () => {
    const email = passwordResetCodeEmail({ to: "a@example.com", code: "01234567", expiresInMinutes: 15 });
    expect(email.html).not.toContain(">Contact Us</a>");
  });
});

function escapeAmp(value: string): string {
  return value.replaceAll("&", "&amp;");
}

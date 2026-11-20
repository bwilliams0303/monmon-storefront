import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSesInput, cleanHeaderValue, sendEmail } from "./index";

const base = { to: "a@example.com", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };
const FROM = "Mon Mon <orders@wearmonmon.com>";

describe("buildSesInput", () => {
  it("defaults Reply-To to no-reply on the sender's domain", () => {
    expect(buildSesInput(base, FROM).ReplyToAddresses).toEqual(["no-reply@wearmonmon.com"]);
  });

  it("lets a message override Reply-To", () => {
    const input = buildSesInput({ ...base, replyTo: "customer@example.com" }, FROM);
    expect(input.ReplyToAddresses).toEqual(["customer@example.com"]);
  });

  it("sends from the default sender unless a message overrides it", () => {
    expect(buildSesInput(base, FROM).FromEmailAddress).toBe(FROM);
    const input = buildSesInput({ ...base, from: { name: "Mon Mon Support", address: "no-reply@wearmonmon.com" } }, FROM);
    expect(input.FromEmailAddress).toBe("Mon Mon Support <no-reply@wearmonmon.com>");
    expect(input.ReplyToAddresses).toEqual(["no-reply@wearmonmon.com"]);
  });

  it("ignores a From override on another domain, or one that is not a plain address", () => {
    for (const address of ["no-reply@evil.example", "no-reply@wearmonmon.com.evil.example", "x@wearmonmon.com>, y@evil.example", "wearmonmon.com"]) {
      expect(buildSesInput({ ...base, from: { name: "Mon Mon Support", address } }, FROM).FromEmailAddress).toBe(FROM);
    }
  });

  it("strips header-injection and address characters from the From name", () => {
    const input = buildSesInput(
      { ...base, from: { name: 'Mon "Mon"\r\nBcc: v@evil.example <x@evil.example>, \\a;b', address: "no-reply@wearmonmon.com" } },
      FROM,
    );
    expect(input.FromEmailAddress).toBe("Mon Mon Bcc: v@evil.example x@evil.example ab <no-reply@wearmonmon.com>");
    expect(input.FromEmailAddress).not.toMatch(/[\r\n\\;,"]/);
  });

  it("RFC 2047 encodes a non-ASCII From name", () => {
    const input = buildSesInput({ ...base, from: { name: "Soporte Mon Mon \u00e9", address: "no-reply@wearmonmon.com" } }, FROM);
    expect(input.FromEmailAddress).toMatch(/^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?= <no-reply@wearmonmon.com>$/);
  });

  it("strips CR, LF and other control characters from every header value (header injection)", () => {
    const input = buildSesInput(
      {
        ...base,
        to: "a@example.com\r\nBcc: victim@example.com",
        subject: "Hello\r\nBcc: victim@example.com\u0000",
        replyTo: "c@example.com\nBcc: victim@example.com",
        attachments: [
          { filename: 'x"\r\nContent-Type: text/html.jpg', contentType: "image/jpeg\r\nX: y", content: Buffer.from([1]) },
        ],
      },
      FROM,
    );
    const headerValues = [
      input.Destination?.ToAddresses?.[0],
      input.Content?.Simple?.Subject?.Data,
      input.ReplyToAddresses?.[0],
      input.Content?.Simple?.Attachments?.[0].FileName,
      input.Content?.Simple?.Attachments?.[0].ContentType,
    ];
    for (const value of headerValues) expect(value).not.toMatch(/[\r\n\u0000"]/);
    expect(input.Content?.Simple?.Subject?.Data).toBe("Hello Bcc: victim@example.com");
  });

  it("sends attachments as base64 attachment parts with their bytes", () => {
    const content = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
    const input = buildSesInput({ ...base, attachments: [{ filename: "a.jpg", contentType: "image/jpeg", content }] }, FROM);
    expect(input.Content?.Simple?.Attachments).toEqual([
      {
        FileName: "a.jpg",
        ContentType: "image/jpeg",
        ContentDisposition: "ATTACHMENT",
        ContentTransferEncoding: "BASE64",
        RawContent: content,
      },
    ]);
  });

  it("has no Attachments key without attachments, so existing emails are unchanged", () => {
    const simple = buildSesInput(base, FROM).Content?.Simple;
    expect(simple && "Attachments" in simple).toBe(false);
  });
});

describe("cleanHeaderValue", () => {
  it("collapses control characters and trims", () => {
    expect(cleanHeaderValue("  a\r\n\r\nb\tc  ")).toBe("a b c");
  });
});

describe("sendEmail outside a deployed stage", () => {
  afterEach(() => vi.restoreAllMocks());

  it("logs attachment count and sizes, never their content", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await sendEmail({
      ...base,
      replyTo: "c@example.com",
      attachments: [{ filename: "a.jpg", contentType: "image/jpeg", content: Buffer.from("SECRETBYTES") }],
    });
    const line = String(info.mock.calls[0][0]);
    expect(line).toContain("attachments=1 (11 bytes)");
    expect(line).toContain("reply-to=c@example.com");
    expect(line).not.toContain("SECRETBYTES");
    expect(line).not.toContain("a.jpg");
  });
});

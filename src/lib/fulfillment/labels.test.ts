import { describe, expect, it, vi } from "vitest";
import {
  SHIPPO_LABEL_HOSTS,
  downloadLabels,
  fetchLabelPdf,
  isAllowedLabelUrl,
  mapWithConcurrency,
  mergeLabelPdfs,
} from "./labels";
import { makePdf, pageSizes, pageTexts } from "./test-utils";

const GOOD = "https://deliver.goshippo.com/abc123.pdf?Expires=1&Signature=x";

describe("isAllowedLabelUrl", () => {
  it("accepts https URLs on the allow-listed hosts", () => {
    for (const host of SHIPPO_LABEL_HOSTS) expect(isAllowedLabelUrl(`https://${host}/a.pdf?x=1`)).toBe(true);
    expect(isAllowedLabelUrl("https://DELIVER.goshippo.com:443/a.pdf")).toBe(true);
  });

  it.each([
    ["http", "http://deliver.goshippo.com/a.pdf"],
    ["other host", "https://example.com/a.pdf"],
    ["look-alike suffix", "https://deliver.goshippo.com.evil.example/a.pdf"],
    ["look-alike prefix", "https://evildeliver.goshippo.com/a.pdf"],
    ["subdomain", "https://x.deliver.goshippo.com/a.pdf"],
    ["credentials trick", "https://deliver.goshippo.com@evil.example/a.pdf"],
    ["credentials", "https://user:pw@deliver.goshippo.com/a.pdf"],
    ["odd port", "https://deliver.goshippo.com:8443/a.pdf"],
    ["IPv4", "https://127.0.0.1/a.pdf"],
    ["metadata IP", "https://169.254.169.254/latest/meta-data/"],
    ["IPv6", "https://[::1]/a.pdf"],
    ["localhost", "https://localhost/a.pdf"],
    ["file", "file:///etc/passwd"],
    ["data", "data:application/pdf;base64,AAAA"],
    ["not a URL", "not a url"],
    ["empty", ""],
  ])("rejects %s", (_name, url) => {
    expect(isAllowedLabelUrl(url)).toBe(false);
  });
});

describe("fetchLabelPdf", () => {
  const pdfResponse = async () => new Response(new Uint8Array(await makePdf()), { status: 200 });

  it("downloads an allow-listed label", async () => {
    const fetchMock = vi.fn(pdfResponse);
    const bytes = await fetchLabelPdf(GOOD, { fetch: fetchMock });
    expect(bytes.byteLength).toBeGreaterThan(100);
    expect(fetchMock).toHaveBeenCalledWith(GOOD, expect.objectContaining({ redirect: "manual" }));
  });

  it("never fetches a URL that is not allow-listed", async () => {
    const fetchMock = vi.fn(pdfResponse);
    for (const url of ["http://deliver.goshippo.com/a.pdf", "https://evil.example/a.pdf", "https://10.0.0.5/a.pdf"]) {
      await expect(fetchLabelPdf(url, { fetch: fetchMock })).rejects.toThrow(/allowed host/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a redirect to another host without fetching it", async () => {
    const fetchMock = vi.fn(
      async () => new Response(null, { status: 302, headers: { location: "https://evil.example/steal" } }),
    );
    await expect(fetchLabelPdf(GOOD, { fetch: fetchMock })).rejects.toThrow(/allowed host/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects a redirect to http or to an internal IP", async () => {
    for (const location of ["http://deliver.goshippo.com/a.pdf", "https://169.254.169.254/x"]) {
      const fetchMock = vi.fn(async () => new Response(null, { status: 301, headers: { location } }));
      await expect(fetchLabelPdf(GOOD, { fetch: fetchMock })).rejects.toThrow(/allowed host/);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it("follows a redirect that stays on the allow-list", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "/other.pdf" } }))
      .mockImplementationOnce(pdfResponse);
    await expect(fetchLabelPdf(GOOD, { fetch: fetchMock })).resolves.toBeInstanceOf(Uint8Array);
    expect(fetchMock.mock.calls[1][0]).toBe("https://deliver.goshippo.com/other.pdf");
  });

  it("gives up on a redirect loop", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 302, headers: { location: GOOD } }));
    await expect(fetchLabelPdf(GOOD, { fetch: fetchMock })).rejects.toThrow(/too many redirects/);
  });

  it("fails on an HTTP error and keeps the URL out of the message", async () => {
    const fetchMock = vi.fn(async () => new Response("nope", { status: 403 }));
    const error = await fetchLabelPdf(GOOD, { fetch: fetchMock }).catch((e: Error) => e);
    expect((error as Error).message).toContain("403");
    expect((error as Error).message).not.toContain("Signature");
  });

  it("rejects an oversized label", async () => {
    const fetchMock = vi.fn(
      async () => new Response("x", { status: 200, headers: { "content-length": String(50 * 1024 * 1024) } }),
    );
    await expect(fetchLabelPdf(GOOD, { fetch: fetchMock })).rejects.toThrow(/too large/);
  });

  it("times out a slow download", async () => {
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
        }),
    );
    await expect(fetchLabelPdf(GOOD, { fetch: fetchMock, timeoutMs: 20 })).rejects.toBeDefined();
  });
});

describe("mapWithConcurrency", () => {
  it("never runs more than the limit at once and keeps the input order", async () => {
    let running = 0;
    let peak = 0;
    const results = await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 5, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return n * 2;
    });
    expect(peak).toBe(5);
    expect(results).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]);
  });
});

describe("mergeLabelPdfs", () => {
  it("merges labels into one PDF in the given order, keeping the 4x6 page size", async () => {
    const merged = await mergeLabelPdfs([
      { orderId: 3, bytes: await makePdf(1, [288, 432], "third-order") },
      { orderId: 1, bytes: await makePdf(2, [288, 432], "first-order") },
    ]);
    const texts = await pageTexts(merged);
    expect(texts).toHaveLength(3);
    expect(texts[0]).toContain("third-order");
    expect(texts[1]).toContain("first-order 1");
    expect(texts[2]).toContain("first-order 2");
    expect((await pageSizes(merged)).every(([w, h]) => w === 288 && h === 432)).toBe(true);
  });

  it("appends a failure page for a missing download and an unreadable file", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const merged = await mergeLabelPdfs([
      { orderId: 1496, bytes: null },
      { orderId: 1497, bytes: await makePdf(1, [288, 432], "ok-label") },
      { orderId: 1498, bytes: new TextEncoder().encode("this is not a pdf") },
    ]);
    // The unreadable file is reported once, by order id; the missing download is reported by the print route.
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0][0])).toContain("Label PDF for order 1498");
    logged.mockRestore();
    const texts = await pageTexts(merged);
    expect(texts).toHaveLength(2);
    expect(texts[0]).toContain("ok-label");
    // The messages wrap on the narrow page, so compare with line breaks flattened.
    const failure = texts[1].replaceAll("\n", " ");
    expect(failure).toContain("MM-1496: could not download label, reprint from the order page");
    expect(failure).toContain("MM-1498: could not download label, reprint from the order page");
    expect(failure).not.toContain("MM-1497");
    expect(await pageSizes(merged)).toEqual([[288, 432], [288, 432]]);
  });

  it("still returns a PDF when every download failed", async () => {
    const merged = await mergeLabelPdfs([{ orderId: 5, bytes: null }]);
    expect(await pageTexts(merged)).toHaveLength(1);
  });
});

describe("downloadLabels", () => {
  it("returns the other labels when one download fails, and reports the failure", async () => {
    const good = await makePdf(1, [288, 432], "good-label");
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("bad") ? new Response("gone", { status: 500 }) : new Response(new Uint8Array(good)),
    );
    const onError = vi.fn();
    const downloads = await downloadLabels(
      [
        { id: 1, labelUrl: "https://deliver.goshippo.com/a.pdf" },
        { id: 2, labelUrl: "https://deliver.goshippo.com/bad.pdf" },
        { id: 3, labelUrl: "https://evil.example/c.pdf" },
        { id: 4, labelUrl: "https://deliver.goshippo.com/d.pdf" },
      ],
      { fetch: fetchMock, onError },
    );
    expect(downloads.map((d) => [d.orderId, d.bytes !== null])).toEqual([
      [1, true],
      [2, false],
      [3, false],
      [4, true],
    ]);
    expect(onError).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.some(([url]) => url.includes("evil.example"))).toBe(false);

    const texts = await pageTexts(await mergeLabelPdfs(downloads));
    expect(texts).toHaveLength(3);
    expect(texts[2]).toContain("MM-2: could not download label");
    expect(texts[2]).toContain("MM-3: could not download label");
  });
});

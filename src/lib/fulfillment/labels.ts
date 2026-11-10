import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { orderNumber } from "@/lib/email/templates";
import { reportError } from "@/lib/monitoring";
import { sanitizeText, wrapText } from "./text";

/**
 * The ONLY hosts a label may be fetched from (SSRF guard). Shippo returns the label as a
 * signed link on deliver.goshippo.com (confirmed against real test-mode labels). Its older
 * links point at Shippo's S3 delivery buckets, listed here from Shippo's documentation.
 * Matching is on the exact host name, so IPs and look-alike hosts never match.
 */
export const SHIPPO_LABEL_HOSTS: readonly string[] = [
  "deliver.goshippo.com",
  "shippo-delivery.s3.amazonaws.com",
  "shippo-delivery-east.s3.amazonaws.com",
];

export const LABEL_FETCH_TIMEOUT_MS = 10_000;
export const LABEL_FETCH_CONCURRENCY = 5;
const MAX_LABEL_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;

/** True only for an https URL on the default port, without credentials, on an allow-listed host. */
export function isAllowedLabelUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    (url.port === "" || url.port === "443") &&
    url.username === "" &&
    url.password === "" &&
    SHIPPO_LABEL_HOSTS.includes(url.hostname.toLowerCase())
  );
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type FetchLabelOptions = {
  fetch?: FetchLike;
  timeoutMs?: number;
};

/**
 * Downloads one label PDF. Every hop (the first URL and each redirect) must pass
 * `isAllowedLabelUrl`; redirects are followed by hand so none can leave the allow-list.
 * Throws a short, URL-free error on any failure (signed URLs must not reach logs).
 */
export async function fetchLabelPdf(
  url: string,
  { fetch: fetchImpl = fetch, timeoutMs = LABEL_FETCH_TIMEOUT_MS }: FetchLabelOptions = {},
): Promise<Uint8Array> {
  const signal = AbortSignal.timeout(timeoutMs);
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedLabelUrl(current)) throw new Error("label URL is not on the allowed host list");
    const response = await fetchImpl(current, { redirect: "manual", signal });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("redirect without a location");
      current = new URL(location, current).toString();
      continue;
    }
    if (!response.ok) throw new Error(`label download failed (HTTP ${response.status})`);
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > MAX_LABEL_BYTES) throw new Error("label file is too large");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_LABEL_BYTES) throw new Error("label file is too large");
    return bytes;
  }
  throw new Error("too many redirects");
}

export type LabelDownload = {
  /** Order id, used for the "MM-<id>" number on the failure page. */
  orderId: number;
  /** The label PDF, or null when it could not be downloaded. */
  bytes: Uint8Array | null;
};

/** Runs `worker` over `items` with at most `limit` in flight; results keep the input order. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

/**
 * Downloads the label for each order (concurrency-limited). A failed download becomes
 * `bytes: null`; `onError` is told why (the reason never contains the label URL).
 */
export async function downloadLabels(
  orders: readonly { id: number; labelUrl: string }[],
  options: FetchLabelOptions & {
    concurrency?: number;
    onError?: (orderId: number, error: unknown) => void;
  } = {},
): Promise<LabelDownload[]> {
  const { concurrency = LABEL_FETCH_CONCURRENCY, onError, ...fetchOptions } = options;
  return mapWithConcurrency(orders, concurrency, async (order) => {
    try {
      return { orderId: order.id, bytes: await fetchLabelPdf(order.labelUrl, fetchOptions) };
    } catch (error) {
      onError?.(order.id, error);
      return { orderId: order.id, bytes: null };
    }
  });
}

// 4x6 inches in PDF points.
const LABEL_WIDTH = 288;
const LABEL_HEIGHT = 432;

/**
 * Merges label PDFs into one document, in the given order, copying every page. Downloads that
 * failed (null bytes) or are not valid PDFs are listed on a final 4x6 page.
 */
export async function mergeLabelPdfs(downloads: readonly LabelDownload[]): Promise<Uint8Array> {
  const merged = await PDFDocument.create();
  const failed: number[] = [];

  for (const download of downloads) {
    if (!download.bytes) {
      failed.push(download.orderId);
      continue;
    }
    try {
      const source = await PDFDocument.load(download.bytes);
      const pages = await merged.copyPages(source, source.getPageIndices());
      for (const page of pages) merged.addPage(page);
    } catch (error) {
      reportError(error, { label: `Label PDF for order ${download.orderId} could not be read` });
      failed.push(download.orderId);
    }
  }

  if (failed.length > 0) {
    const font = await merged.embedFont(StandardFonts.Helvetica);
    const bold = await merged.embedFont(StandardFonts.HelveticaBold);
    const page = merged.addPage([LABEL_WIDTH, LABEL_HEIGHT]);
    const margin = 20;
    let y = LABEL_HEIGHT - margin - 12;
    page.drawText("Labels that need attention", { x: margin, y, size: 12, font: bold, color: rgb(0, 0, 0) });
    y -= 22;
    for (const orderId of failed) {
      const message = `${orderNumber({ id: orderId })}: could not download label, reprint from the order page`;
      for (const line of wrapText(sanitizeText(message, font), font, 10, LABEL_WIDTH - margin * 2)) {
        if (y < margin) break;
        page.drawText(line, { x: margin, y, size: 10, font, color: rgb(0, 0, 0) });
        y -= 14;
      }
      y -= 4;
    }
  }

  return merged.save();
}

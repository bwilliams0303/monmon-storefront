import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdmin = vi.fn();
vi.mock("@/lib/auth/dal", () => ({ requireAdmin: () => requireAdmin() }));
const getDb = vi.fn();
vi.mock("@/lib/db", () => ({ getDb: () => getDb(), orders: {}, orderItems: {} }));
const loadOrdersForPrint = vi.fn();
vi.mock("@/lib/fulfillment/load", () => ({ loadOrdersForPrint: (...args: unknown[]) => loadOrdersForPrint(...args) }));
vi.mock("@/lib/monitoring", () => ({ reportError: vi.fn() }));

import { makePdf, pageTexts } from "@/lib/fulfillment/test-utils";
import type { PrintableOrder } from "@/lib/fulfillment/types";
import { GET as getLabels } from "./labels/route";
import { GET as getSlips } from "./packing-slips/route";

const fetchMock = vi.fn();
const notFoundError = new Error("NEXT_HTTP_ERROR_FALLBACK;404");

const request = (path: string) => new Request(`http://localhost:3000/admin/orders/print/${path}`);

const printable = (id: number, extra: Partial<PrintableOrder> = {}): PrintableOrder => ({
  id,
  createdAt: new Date("2026-10-01T18:00:00Z"),
  customerName: "Jane",
  shippingAddress: { name: "Jane", line1: "1 Main", city: "Orem", state: "UT", postalCode: "84057", country: "US" },
  shippingRateName: "Standard shipping",
  shippingService: "standard",
  fulfillmentStatus: "unfulfilled",
  labelUrl: null,
  items: [{ productName: "Tee", variantLabel: "Black / M", sku: `T-${id}`, quantity: 1 }],
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  requireAdmin.mockResolvedValue({ email: "admin@example.com" });
  getDb.mockReturnValue({});
});

describe.each([
  ["labels", getLabels],
  ["packing-slips", getSlips],
])("GET /admin/orders/print/%s", (name, GET) => {
  it("rejects a non-admin before touching the database or the network", async () => {
    requireAdmin.mockRejectedValue(notFoundError);
    await expect(GET(request(`${name}?ids=1,2`))).rejects.toBe(notFoundError);
    expect(getDb).not.toHaveBeenCalled();
    expect(loadOrdersForPrint).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks admin before validating the ids", async () => {
    requireAdmin.mockRejectedValue(notFoundError);
    await expect(GET(request(`${name}?ids=garbage`))).rejects.toBe(notFoundError);
  });

  it.each(["", "?ids=", "?ids=abc", "?ids=0", "?ids=1,-2", "?ids=1.5"])("answers 400 for invalid ids (%s)", async (query) => {
    const response = await GET(request(`${name}${query}`));
    expect(response.status).toBe(400);
    expect(loadOrdersForPrint).not.toHaveBeenCalled();
  });

  it("answers 400 for more than 100 ids", async () => {
    const ids = Array.from({ length: 101 }, (_, i) => i + 1).join(",");
    expect((await GET(request(`${name}?ids=${ids}`))).status).toBe(400);
  });
});

describe("labels route", () => {
  it("returns one combined no-store PDF in the requested order", async () => {
    loadOrdersForPrint.mockResolvedValue([
      printable(2, { labelUrl: "https://deliver.goshippo.com/two.pdf?Signature=x" }),
      printable(1, { labelUrl: "https://deliver.goshippo.com/one.pdf?Signature=x" }),
      printable(3),
    ]);
    fetchMock.mockImplementation(async (url: string) =>
      new Response(new Uint8Array(await makePdf(1, [288, 432], url.includes("two") ? "label-two" : "label-one"))),
    );
    const response = await getLabels(request("labels?ids=2,1,3,2"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toMatch(/^inline; filename=/);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(loadOrdersForPrint.mock.calls[0][1]).toEqual([2, 1, 3]);
    expect(fetchMock).toHaveBeenCalledTimes(2); // order 3 has no label
    const texts = await pageTexts(new Uint8Array(await response.arrayBuffer()));
    expect(texts).toHaveLength(2);
    expect(texts[0]).toContain("label-two");
    expect(texts[1]).toContain("label-one");
  });

  it("answers 404 when none of the orders has a label", async () => {
    loadOrdersForPrint.mockResolvedValue([printable(1), printable(2)]);
    const response = await getLabels(request("labels?ids=1,2"));
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never fetches a stored URL outside the allow-list, and still returns the rest", async () => {
    loadOrdersForPrint.mockResolvedValue([
      printable(1, { labelUrl: "https://169.254.169.254/latest/meta-data/" }),
      printable(2, { labelUrl: "https://deliver.goshippo.com/two.pdf" }),
    ]);
    fetchMock.mockImplementation(async () => new Response(new Uint8Array(await makePdf(1, [288, 432], "ok-label"))));
    const response = await getLabels(request("labels?ids=1,2"));
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://deliver.goshippo.com/two.pdf");
    const texts = await pageTexts(new Uint8Array(await response.arrayBuffer()));
    expect(texts[0]).toContain("ok-label");
    expect(texts[1]).toContain("MM-1");
  });
});

describe("packing slips route", () => {
  it("returns a PDF with the pick list and a slip per order", async () => {
    loadOrdersForPrint.mockResolvedValue([printable(1), printable(2)]);
    const response = await getSlips(request("packing-slips?ids=1,2"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await pageTexts(new Uint8Array(await response.arrayBuffer()))).toHaveLength(3);
  });

  it("honors size=4x6 and rejects unknown sizes", async () => {
    loadOrdersForPrint.mockResolvedValue([printable(1)]);
    expect((await getSlips(request("packing-slips?ids=1&size=4x6"))).status).toBe(200);
    expect((await getSlips(request("packing-slips?ids=1&size=a4"))).status).toBe(400);
  });

  it("answers 404 when every order is missing or canceled", async () => {
    loadOrdersForPrint.mockResolvedValue([printable(1, { fulfillmentStatus: "canceled" })]);
    expect((await getSlips(request("packing-slips?ids=1"))).status).toBe(404);
    loadOrdersForPrint.mockResolvedValue([]);
    expect((await getSlips(request("packing-slips?ids=9"))).status).toBe(404);
  });
});

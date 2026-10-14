import { describe, expect, it, vi } from "vitest";
import { SHIP_FROM } from "./config";
import { createShippoClient, ShippoError } from "./shippo";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const TO = {
  name: "Test Buyer",
  street1: "123 Fake St",
  city: "Orem",
  state: "UT",
  zip: "84057",
  country: "US",
};

describe("Shippo client", () => {
  it("creates a shipment in inches and ounces and maps the rates", async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      void url;
      void init;
      return jsonResponse({
        rates: [
          { object_id: "r1", provider: "USPS", servicelevel: { name: "Priority Mail" }, amount: "9.45", estimated_days: 2 },
        ],
      });
    });
    const client = createShippoClient("shippo_test_abc", fetchFn as unknown as typeof fetch);

    const rates = await client.getRates({
      to: TO,
      parcel: { length: 10, width: 8, height: 4, weightOz: 12.5 },
    });

    expect(rates).toEqual([
      { id: "r1", provider: "USPS", service: "Priority Mail", amountCents: 945, estimatedDays: 2 },
    ]);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe("https://api.goshippo.com/shipments/");
    expect((init!.headers as Record<string, string>).Authorization).toBe("ShippoToken shippo_test_abc");
    const body = JSON.parse(init!.body as string);
    expect(body.address_from).toEqual(SHIP_FROM);
    expect(body.address_to).toEqual(TO);
    expect(body.parcels[0]).toMatchObject({
      length: "10",
      distance_unit: "in",
      weight: "12.5",
      mass_unit: "oz",
    });
  });

  it("asks for a scan-based return label with extra.is_return, leaving the addresses as for an outbound shipment", async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      void url;
      void init;
      return jsonResponse({ rates: [{ object_id: "r1", provider: "USPS", servicelevel: { name: "Ground Advantage" }, amount: "6.57" }] });
    });
    const client = createShippoClient("shippo_test_abc", fetchFn as unknown as typeof fetch);

    await client.getRates({ to: TO, parcel: { length: 10, width: 8, height: 4, weightOz: 12 }, isReturn: true });
    await client.getRates({ to: TO, parcel: { length: 10, width: 8, height: 4, weightOz: 12 } });

    const returnBody = JSON.parse(fetchFn.mock.calls[0][1]!.body as string);
    expect(returnBody.extra).toEqual({ is_return: true });
    expect(returnBody.address_from).toEqual(SHIP_FROM);
    expect(returnBody.address_to).toEqual(TO);
    expect(JSON.parse(fetchFn.mock.calls[1][1]!.body as string)).not.toHaveProperty("extra");
  });

  it("buys a 4x6 PDF label", async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      void url;
      void init;
      return jsonResponse({
        object_id: "tx1",
        status: "SUCCESS",
        rate: "r1",
        tracking_number: "TRACK1",
        tracking_url_provider: "https://track.example.test/TRACK1",
        label_url: "https://labels.example.test/1.pdf",
        messages: [],
      });
    });
    const client = createShippoClient("shippo_test_abc", fetchFn as unknown as typeof fetch);

    const purchase = await client.buyLabel("r1", "MM-1");

    expect(purchase).toMatchObject({
      transactionId: "tx1",
      status: "SUCCESS",
      trackingNumber: "TRACK1",
      labelUrl: "https://labels.example.test/1.pdf",
      rateId: "r1",
    });
    const body = JSON.parse(fetchFn.mock.calls[0][1]!.body as string);
    expect(body).toMatchObject({ rate: "r1", label_file_type: "PDF_4x6", async: false, metadata: "MM-1" });
  });

  it("raises a friendly error when no rates come back", async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ rates: [], messages: [{ text: "Address is invalid." }] }));
    const client = createShippoClient("shippo_test_abc", fetchFn as unknown as typeof fetch);
    await expect(
      client.getRates({ to: TO, parcel: { length: 1, width: 1, height: 1, weightOz: 1 } }),
    ).rejects.toThrow(/no shipping rates.*Address is invalid/);
  });

  it("explains a rejected token and an unreachable Shippo", async () => {
    const rejected = createShippoClient(
      "shippo_test_bad",
      (async () => jsonResponse({ detail: "Invalid token" }, 401)) as unknown as typeof fetch,
    );
    await expect(rejected.getTransaction("tx1")).rejects.toThrow(ShippoError);
    await expect(rejected.getTransaction("tx1")).rejects.toThrow(/credentials/);

    const down = createShippoClient("shippo_test_abc", (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch);
    await expect(down.getTransaction("tx1")).rejects.toThrow(/Could not reach Shippo/);
  });
});

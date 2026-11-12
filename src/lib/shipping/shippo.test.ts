import { describe, expect, it, vi } from "vitest";
import { SHIP_FROM } from "./config";
import type { Order } from "@/lib/db";
import { createShippoClient, ShippoError, ShippoUnknownOutcomeError, shippoAddressFor } from "./shippo";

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

  it("treats a timeout or a 5xx on the purchase as an unknown outcome, but a 4xx as a plain refusal", async () => {
    const timedOut = createShippoClient("shippo_test_abc", (async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    }) as unknown as typeof fetch);
    await expect(timedOut.buyLabel("r1", "MM-1")).rejects.toBeInstanceOf(ShippoUnknownOutcomeError);

    const serverError = createShippoClient(
      "shippo_test_abc",
      (async () => jsonResponse({}, 503)) as unknown as typeof fetch,
    );
    await expect(serverError.buyLabel("r1", "MM-1")).rejects.toBeInstanceOf(ShippoUnknownOutcomeError);

    const refused = createShippoClient(
      "shippo_test_abc",
      (async () => jsonResponse({ detail: "Bad rate" }, 400)) as unknown as typeof fetch,
    );
    const error = await refused.buyLabel("r1", "MM-1").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ShippoError);
    expect(error).not.toBeInstanceOf(ShippoUnknownOutcomeError);
  });

  it("treats an unreadable 2xx reply, or a purchase reply with no id or status, as an unknown outcome", async () => {
    const html = createShippoClient(
      "shippo_test_abc",
      (async () => new Response("<html", { status: 200 })) as unknown as typeof fetch,
    );
    await expect(html.buyLabel("r1", "MM-1")).rejects.toBeInstanceOf(ShippoUnknownOutcomeError);
    await expect(html.getTransaction("tx1")).rejects.toBeInstanceOf(ShippoUnknownOutcomeError);

    const empty = createShippoClient(
      "shippo_test_abc",
      (async () => jsonResponse({})) as unknown as typeof fetch,
    );
    await expect(empty.buyLabel("r1", "MM-1")).rejects.toBeInstanceOf(ShippoUnknownOutcomeError);

    const noStatus = createShippoClient(
      "shippo_test_abc",
      (async () => jsonResponse({ object_id: "tx1" })) as unknown as typeof fetch,
    );
    await expect(noStatus.buyLabel("r1", "MM-1")).rejects.toBeInstanceOf(ShippoUnknownOutcomeError);
  });

  it("aborts every call before the 45 s server timeout: the purchase after 20 s, the rest after 10 s", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      const fetchFn = vi.fn(async () => jsonResponse({ object_id: "tx1", status: "SUCCESS" }));
      const client = createShippoClient("shippo_test_abc", fetchFn as unknown as typeof fetch);
      await client.getTransaction("tx1");
      await client.buyLabel("r1", "MM-1");
      expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([10_000, 20_000]);
    } finally {
      timeout.mockRestore();
    }
  });
});

describe("shippoAddressFor", () => {
  const order = (shippingAddress: Order["shippingAddress"]) =>
    ({ email: "buyer@example.com", shippingAddress }) as Order;

  it("maps the order's address and email to Shippo's field names", () => {
    expect(
      shippoAddressFor(
        order({ name: "Pat", line1: "1 Test Ln", line2: "Apt 2", city: "Orem", state: "UT", postalCode: "84057", country: "US", phone: "8015550100" }),
      ),
    ).toEqual({
      name: "Pat",
      street1: "1 Test Ln",
      street2: "Apt 2",
      city: "Orem",
      state: "UT",
      zip: "84057",
      country: "US",
      phone: "8015550100",
      email: "buyer@example.com",
    });
  });

  it("leaves out an empty second line and phone, and returns null when the address is incomplete", () => {
    const full = { name: "Pat", line1: "1 Test Ln", city: "Orem", state: "UT", postalCode: "84057", country: "US" };
    const result = shippoAddressFor(order({ ...full, line2: "", phone: "" }));
    expect(result).toEqual({ name: "Pat", street1: "1 Test Ln", city: "Orem", state: "UT", zip: "84057", country: "US", email: "buyer@example.com" });
    expect(result).not.toHaveProperty("street2");
    expect(shippoAddressFor(order({ ...full, city: "" }))).toBeNull();
    expect(shippoAddressFor(order(null))).toBeNull();
  });
});

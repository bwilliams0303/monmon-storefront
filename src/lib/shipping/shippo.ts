import type { Order } from "@/lib/db";
import { env } from "@/lib/env";
import { SHIP_FROM } from "./config";
import type { ShippoRate } from "./rates";

const BASE_URL = "https://api.goshippo.com";
// The server Lambda times out at 45 s (infra/web.ts). Buying a label is a rates lookup plus a purchase,
// so even both at their limits (10 s + 20 s) finish with time to spare, and a slow Shippo is aborted
// here instead of leaving the Lambda to be killed mid-purchase.
const TIMEOUT_MS = 10_000;
const PURCHASE_TIMEOUT_MS = 20_000;

/** A Shippo failure with a message that is safe and useful to show an admin. */
export class ShippoError extends Error {}

/**
 * The request may have reached Shippo but we never got a clear answer (timeout, dropped connection,
 * a 5xx reply). For a purchase this means a label may have been bought: never retry blindly.
 */
export class ShippoUnknownOutcomeError extends ShippoError {}

export type ShippoAddress = {
  name: string;
  street1: string;
  street2?: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  phone?: string;
  email?: string;
};

/** The customer's address as Shippo wants it, or null when the order's address is incomplete. */
export function shippoAddressFor(order: Order): ShippoAddress | null {
  const a = order.shippingAddress;
  if (!a?.name || !a.line1 || !a.city || !a.state || !a.postalCode || !a.country) return null;
  return {
    name: a.name,
    street1: a.line1,
    ...(a.line2 ? { street2: a.line2 } : {}),
    city: a.city,
    state: a.state,
    zip: a.postalCode,
    country: a.country,
    ...(a.phone ? { phone: a.phone } : {}),
    email: order.email,
  };
}

export type ShippoParcel = {
  length: number;
  width: number;
  height: number;
  weightOz: number;
};

export type ShippoPurchase = {
  transactionId: string;
  /** SUCCESS: label ready. ERROR: Shippo refused. PENDING: still being created. */
  status: "SUCCESS" | "ERROR" | "PENDING";
  trackingNumber: string | null;
  trackingUrl: string | null;
  labelUrl: string | null;
  messages: string[];
  /** Shippo rate object id the label was bought with. */
  rateId: string | null;
};

/** The slice of Shippo that label purchase uses (easy to fake in tests). */
export type ShippoClient = {
  /**
   * `isReturn` asks for a scan-based return label (billed only when used): `to` is still the
   * customer and the ship-from address is still ours, and Shippo swaps them on the label.
   */
  getRates(input: { to: ShippoAddress; parcel: ShippoParcel; isReturn?: boolean }): Promise<ShippoRate[]>;
  getRate(rateId: string): Promise<ShippoRate>;
  buyLabel(rateId: string, metadata: string): Promise<ShippoPurchase>;
  getTransaction(transactionId: string): Promise<ShippoPurchase>;
};

type Json = Record<string, unknown>;

function messagesOf(body: Json): string[] {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  return messages
    .map((m) => (m && typeof m === "object" ? String((m as Json).text ?? "") : String(m)))
    .filter(Boolean);
}

function toRate(raw: Json): ShippoRate {
  const service = raw.servicelevel as Json | undefined;
  return {
    id: String(raw.object_id),
    provider: String(raw.provider ?? ""),
    service: String(service?.name ?? ""),
    ...(typeof service?.token === "string" ? { token: service.token } : {}),
    amountCents: Math.round(Number.parseFloat(String(raw.amount)) * 100),
    estimatedDays: typeof raw.estimated_days === "number" ? raw.estimated_days : null,
  };
}

function toPurchase(raw: Json): ShippoPurchase {
  const status =
    raw.status === "SUCCESS"
      ? "SUCCESS"
      : raw.status === "QUEUED" || raw.status === "WAITING"
        ? "PENDING"
        : "ERROR";
  const str = (value: unknown) => (typeof value === "string" && value ? value : null);
  return {
    transactionId: String(raw.object_id),
    status,
    trackingNumber: str(raw.tracking_number),
    trackingUrl: str(raw.tracking_url_provider),
    labelUrl: str(raw.label_url),
    messages: messagesOf(raw),
    rateId: typeof raw.rate === "string" ? raw.rate : null,
  };
}

/** Thin REST client for the few Shippo endpoints we use. `fetchFn` is injectable for tests. */
export function createShippoClient(token: string, fetchFn: typeof fetch = fetch): ShippoClient {
  async function request(path: string, body?: Json, timeoutMs = TIMEOUT_MS): Promise<Json> {
    let response: Response;
    try {
      response = await fetchFn(`${BASE_URL}${path}`, {
        method: body ? "POST" : "GET",
        headers: { Authorization: `ShippoToken ${token}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ShippoUnknownOutcomeError("Could not reach Shippo. Check the connection and try again.");
    }
    // An error reply may have no usable body (the status is what matters), but a 2xx we cannot read
    // may still mean the call took effect: for a purchase that is an unknown outcome.
    let parsed: unknown = null;
    let readable = true;
    try {
      parsed = await response.json();
    } catch {
      readable = false;
    }
    const json = (parsed && typeof parsed === "object" ? parsed : {}) as Json;
    if (response.status >= 500) {
      throw new ShippoUnknownOutcomeError(`Shippo had a problem and returned an error (${response.status}).`);
    }
    if (!response.ok) {
      const detail = typeof json.detail === "string" ? json.detail : "";
      throw new ShippoError(
        response.status === 401 || response.status === 403
          ? "Shippo rejected our credentials. The Shippo API token needs to be checked."
          : `Shippo returned an error (${response.status}). ${detail}`.trim(),
      );
    }
    if (!readable) throw new ShippoUnknownOutcomeError("Shippo's reply could not be read.");
    return json;
  }

  return {
    async getRates({ to, parcel, isReturn }) {
      const shipment = await request("/shipments/", {
        address_from: SHIP_FROM,
        address_to: to,
        parcels: [
          {
            length: String(parcel.length),
            width: String(parcel.width),
            height: String(parcel.height),
            distance_unit: "in",
            weight: String(parcel.weightOz),
            mass_unit: "oz",
          },
        ],
        ...(isReturn ? { extra: { is_return: true } } : {}),
        async: false,
      });
      const rates = Array.isArray(shipment.rates) ? (shipment.rates as Json[]) : [];
      if (rates.length === 0) {
        const detail = messagesOf(shipment).slice(0, 2).join(" ");
        throw new ShippoError(
          `Shippo found no shipping rates for this package and address. ${detail}`.trim(),
        );
      }
      return rates.map(toRate);
    },
    async getRate(rateId) {
      return toRate(await request(`/rates/${encodeURIComponent(rateId)}`));
    },
    async buyLabel(rateId, metadata) {
      const reply = await request(
        "/transactions/",
        { rate: rateId, label_file_type: "PDF_4x6", async: false, metadata },
        PURCHASE_TIMEOUT_MS,
      );
      // A reply with no transaction id or status does not say whether a label was bought.
      if (!reply.object_id || typeof reply.status !== "string") {
        throw new ShippoUnknownOutcomeError("Shippo's reply could not be read.");
      }
      return toPurchase(reply);
    },
    async getTransaction(transactionId) {
      return toPurchase(await request(`/transactions/${encodeURIComponent(transactionId)}`));
    },
  };
}

/** The real client, using SHIPPO_API_TOKEN (env() insists it is a test token). */
export function getShippo(): ShippoClient {
  return createShippoClient(env().SHIPPO_API_TOKEN);
}

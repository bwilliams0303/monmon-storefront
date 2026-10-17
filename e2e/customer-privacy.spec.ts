import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  deleteTestOrder,
  getVariantMeasurements,
  insertTestOrder,
  setVariantMeasurements,
  type Measurements,
} from "./db";

// Weights and folded sizes are admin-only. A seeded variant is given distinctive numbers, then every
// page a customer can reach is fetched and must not contain them (nor the names of the fields).

const SKU = "CT-WHI-M"; // Classic Tee, White, M
const SECRET = { weightOz: 13.37, lengthIn: 21.37, widthIn: 17.31, heightIn: 3.33 };
const SECRET_SCALE = 77.77;
const NUMBERS = ["13.37", "21.37", "17.31", "3.33", "77.77"];
const FIELD_NAMES = /weightOz|lengthIn|widthIn|heightIn|actualWeightOz|weight_oz|length_in|width_in|height_in/;

test.describe("customers never see weights or folded sizes", () => {
  let original: Measurements;
  let orderId: number | null = null;

  test.beforeAll(async () => {
    original = await getVariantMeasurements(SKU);
    await setVariantMeasurements(SKU, SECRET);
  });

  test.afterAll(async () => {
    await setVariantMeasurements(SKU, original);
    if (orderId !== null) await deleteTestOrder(orderId);
  });

  function expectClean(body: string, where: string) {
    expect(body.length, `${where} came back empty`).toBeGreaterThan(200);
    expect(body, `${where} contains a weight or size field`).not.toMatch(FIELD_NAMES);
    for (const number of NUMBERS) expect(body, `${where} contains ${number}`).not.toContain(number);
  }

  test("storefront pages, search, sitemap and structured data", async ({ request }) => {
    const paths = [
      "/",
      "/products/classic-tee",
      "/products/classic-tee?color=White&size=M",
      "/collections/all",
      "/collections/essentials",
      "/search?q=classic",
      "/cart",
      "/sitemap.xml",
    ];
    for (const path of paths) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expectClean(await response.text(), path);
    }
  });

  test("the private order page", async ({ page, request }) => {
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      withMeasurements: { actualWeightOz: SECRET_SCALE, ...SECRET },
      items: [{ name: "E2E Privacy Tee", variantLabel: "White / M", unitPriceCents: 2800, quantity: 2 }],
    });
    orderId = order.id;

    await page.goto(`/orders/${order.viewToken}`);
    await expect(page.getByText("E2E Privacy Tee")).toBeVisible(); // it really rendered
    const response = await request.get(`/orders/${order.viewToken}`);
    expect(response.status()).toBe(200);
    expectClean(await response.text(), "the order page");
  });
});

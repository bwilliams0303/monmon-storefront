import { describe, expect, it } from "vitest";
import { STORE_CONFIG } from "../store-config.ts";
import {
  addIntent,
  dropIntent,
  hasPendingIntents,
  intentFromForm,
  optimisticLine,
  type IntentMap,
} from "./optimistic.ts";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const line = { variantId: 7, quantity: 2, unitPriceCents: 3200, guessTotal: true };

describe("intentFromForm", () => {
  it("reads a quantity change", () => {
    expect(intentFromForm("set", form({ variantId: "7", quantity: "3" }))).toEqual({
      kind: "set",
      variantId: 7,
      quantity: 3,
    });
  });

  it("clamps the quantity to 1 through the per-line maximum", () => {
    const max = STORE_CONFIG.maxQuantityPerLine;
    expect(intentFromForm("set", form({ variantId: "7", quantity: "0" }))).toMatchObject({ quantity: 1 });
    expect(intentFromForm("set", form({ variantId: "7", quantity: String(max + 5) }))).toMatchObject({ quantity: max });
  });

  it("reads a removal and ignores any quantity", () => {
    expect(intentFromForm("remove", form({ variantId: "7", quantity: "9" }))).toEqual({ kind: "remove", variantId: 7 });
  });

  it("returns null for a missing or bad form", () => {
    expect(intentFromForm("set", null)).toBeNull();
    expect(intentFromForm("set", form({ quantity: "2" }))).toBeNull();
    expect(intentFromForm("set", form({ variantId: "abc", quantity: "2" }))).toBeNull();
    expect(intentFromForm("set", form({ variantId: "7", quantity: "x" }))).toBeNull();
  });
});

describe("optimisticLine", () => {
  it("shows the new quantity and unit price x quantity", () => {
    const intents = addIntent({}, { kind: "set", variantId: 7, quantity: 5 });
    expect(optimisticLine(line, intents)).toEqual({ removed: false, quantity: 5, lineTotalCents: 16000 });
  });

  it("keeps the server's total for a line whose total follows a server rule", () => {
    const intents = addIntent({}, { kind: "set", variantId: 7, quantity: 5 });
    expect(optimisticLine({ ...line, guessTotal: false }, intents)).toEqual({
      removed: false,
      quantity: 5,
      lineTotalCents: null,
    });
  });

  it("hides a removed line", () => {
    const intents = addIntent({}, { kind: "remove", variantId: 7 });
    expect(optimisticLine(line, intents).removed).toBe(true);
  });

  it("removal wins over a quantity change", () => {
    let intents: IntentMap = addIntent({}, { kind: "set", variantId: 7, quantity: 5 });
    intents = addIntent(intents, { kind: "remove", variantId: 7 });
    expect(optimisticLine(line, intents).removed).toBe(true);
  });

  it("ignores updates for other lines and returns to the server's values once dropped", () => {
    const other = addIntent({}, { kind: "set", variantId: 8, quantity: 5 });
    expect(optimisticLine(line, other)).toEqual({ removed: false, quantity: 2, lineTotalCents: null });
    const mine = addIntent({}, { kind: "set", variantId: 7, quantity: 5 });
    const after = dropIntent(mine, "set:7");
    expect(optimisticLine(line, after)).toEqual({ removed: false, quantity: 2, lineTotalCents: null });
  });
});

describe("pending intents", () => {
  it("tracks whether anything is in flight", () => {
    expect(hasPendingIntents({})).toBe(false);
    const one = addIntent({}, { kind: "remove", variantId: 7 });
    expect(hasPendingIntents(one)).toBe(true);
    expect(hasPendingIntents(dropIntent(one, "remove:7"))).toBe(false);
    expect(dropIntent(one, "missing")).toBe(one);
  });
});

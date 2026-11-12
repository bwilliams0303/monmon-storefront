import { describe, expect, it } from "vitest";
import {
  ReturnAmountError,
  allocate,
  computeReturnAmounts,
  returnBlockedReasons,
  returnableQuantity,
  type AmountLine,
  type AmountOrder,
} from "./amounts";

// The worked example from the docs: A $40 x1, B $30 x2, 10% off, $8 shipping, 8% tax on items
// after the discount and on the shipping.
const order: AmountOrder = { discountCents: 1000, shippingCents: 800, taxCents: 784, totalCents: 10584 };
const lines: AmountLine[] = [
  { id: 1, unitPriceCents: 4000, quantity: 1, alreadyReturned: 0 },
  { id: 2, unitPriceCents: 3000, quantity: 2, alreadyReturned: 0 },
];

describe("allocate", () => {
  it("always adds up to the total", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(1, [5, 5, 5])).toEqual([1, 0, 0]);
    expect(allocate(7, [0, 3, 0, 3])).toEqual([0, 4, 0, 3]);
  });

  it("gives the biggest remainder the odd cent, ties to the earlier entry", () => {
    expect(allocate(10, [1, 2])).toEqual([3, 7]);
    expect(allocate(5, [1, 1])).toEqual([3, 2]);
  });

  it("returns zeros for no money or no weight", () => {
    expect(allocate(0, [3, 4])).toEqual([0, 0]);
    expect(allocate(50, [0, 0])).toEqual([0, 0]);
  });
});

describe("computeReturnAmounts", () => {
  it("values one unit as price minus its discount share plus its tax share, with no shipping", () => {
    const result = computeReturnAmounts({
      order,
      lines,
      selection: [{ orderItemId: 2, quantity: 1 }],
      alreadyPaidBackCents: 0,
    });
    // B: $30 - $3.00 discount + $2.16 tax. The $8 shipping and its $0.64 tax are not included.
    expect(result).toEqual({
      itemCents: 3000,
      discountCents: 300,
      taxCents: 216,
      shippingCents: 0,
      totalCents: 2916,
      capped: false,
    });
  });

  it("returning everything gives back the items and their tax, not the shipping", () => {
    const result = computeReturnAmounts({
      order,
      lines,
      selection: [
        { orderItemId: 1, quantity: 1 },
        { orderItemId: 2, quantity: 2 },
      ],
      alreadyPaidBackCents: 0,
    });
    expect(result).toMatchObject({ itemCents: 10000, discountCents: 1000, taxCents: 720, shippingCents: 0 });
    // Paid $105.84, minus the $8.00 shipping and its $0.64 tax, is $97.20.
    expect(result.totalCents).toBe(9720);
  });

  it("adds the original shipping and its tax when asked, so a full return equals what was paid", () => {
    const result = computeReturnAmounts({
      order,
      lines,
      selection: [
        { orderItemId: 1, quantity: 1 },
        { orderItemId: 2, quantity: 2 },
      ],
      refundShipping: true,
      alreadyPaidBackCents: 0,
    });
    expect(result).toMatchObject({ shippingCents: 800, taxCents: 784, totalCents: 10584, capped: false });
  });

  it("does not pay the shipping twice", () => {
    const result = computeReturnAmounts({
      order,
      lines,
      selection: [{ orderItemId: 1, quantity: 1 }],
      refundShipping: true,
      shippingAlreadyRefunded: true,
      alreadyPaidBackCents: 0,
    });
    expect(result.shippingCents).toBe(0);
  });

  it("counts units already returned: the second unit of a line gets the other half of the odd cents", () => {
    // 3 identical $10.01 units, $1 off: 1001*3 = 3003; discount 100 -> units 34, 33, 33.
    const odd: AmountLine[] = [{ id: 5, unitPriceCents: 1001, quantity: 3, alreadyReturned: 0 }];
    const o: AmountOrder = { discountCents: 100, shippingCents: 0, taxCents: 0, totalCents: 2903 };
    const amount = (alreadyReturned: number, quantity: number) =>
      computeReturnAmounts({
        order: o,
        lines: [{ ...odd[0], alreadyReturned }],
        selection: [{ orderItemId: 5, quantity }],
        alreadyPaidBackCents: 0,
      }).totalCents;
    expect(amount(0, 1)).toBe(1001 - 34);
    expect(amount(1, 1)).toBe(1001 - 33);
    expect(amount(2, 1)).toBe(1001 - 33);
    expect(amount(0, 1) + amount(1, 1) + amount(2, 1)).toBe(2903);
    expect(amount(0, 3)).toBe(2903);
  });

  it("handles an order with no discount, no tax and free shipping", () => {
    const result = computeReturnAmounts({
      order: { discountCents: 0, shippingCents: 0, taxCents: 0, totalCents: 8000 },
      lines: [{ id: 1, unitPriceCents: 4000, quantity: 2, alreadyReturned: 0 }],
      selection: [{ orderItemId: 1, quantity: 2 }],
      alreadyPaidBackCents: 0,
    });
    expect(result.totalCents).toBe(8000);
  });

  it("gives all the tax to the items when the shipping is free", () => {
    const result = computeReturnAmounts({
      order: { discountCents: 0, shippingCents: 0, taxCents: 600, totalCents: 8600 },
      lines: [{ id: 1, unitPriceCents: 8000, quantity: 1, alreadyReturned: 0 }],
      selection: [{ orderItemId: 1, quantity: 1 }],
      alreadyPaidBackCents: 0,
    });
    expect(result).toMatchObject({ taxCents: 600, totalCents: 8600 });
  });

  it("copes with a 100% discount", () => {
    const result = computeReturnAmounts({
      order: { discountCents: 3000, shippingCents: 800, taxCents: 0, totalCents: 800 },
      lines: [{ id: 1, unitPriceCents: 3000, quantity: 1, alreadyReturned: 0 }],
      selection: [{ orderItemId: 1, quantity: 1 }],
      alreadyPaidBackCents: 0,
    });
    expect(result.totalCents).toBe(0);
  });

  it("lowers the total to what is left after earlier returns and refunds", () => {
    const result = computeReturnAmounts({
      order,
      lines,
      selection: [{ orderItemId: 2, quantity: 1 }],
      alreadyPaidBackCents: 10584 - 2000,
    });
    expect(result.capped).toBe(true);
    expect(result.totalCents).toBe(2000);
    // The pieces still add up to the total: tax is cut first.
    expect(result.itemCents - result.discountCents + result.taxCents + result.shippingCents).toBe(2000);
  });

  it("gives nothing once everything has been paid back", () => {
    const result = computeReturnAmounts({
      order,
      lines,
      selection: [{ orderItemId: 1, quantity: 1 }],
      alreadyPaidBackCents: 10584,
    });
    expect(result.totalCents).toBe(0);
    expect(result.capped).toBe(true);
    expect(result.itemCents - result.discountCents + result.taxCents + result.shippingCents).toBe(0);
  });

  it("rejects selections that cannot be returned", () => {
    const run = (selection: { orderItemId: number; quantity: number }[], l = lines) =>
      computeReturnAmounts({ order, lines: l, selection, alreadyPaidBackCents: 0 });
    expect(() => run([])).toThrow(ReturnAmountError);
    expect(() => run([{ orderItemId: 99, quantity: 1 }])).toThrow(/not part of this order/);
    expect(() => run([{ orderItemId: 1, quantity: 0 }])).toThrow(ReturnAmountError);
    expect(() => run([{ orderItemId: 1, quantity: 1.5 }])).toThrow(ReturnAmountError);
    expect(() => run([{ orderItemId: 2, quantity: 3 }])).toThrow(/more of an item/);
    expect(() =>
      run([{ orderItemId: 2, quantity: 1 }], [lines[0], { ...lines[1], alreadyReturned: 2 }]),
    ).toThrow(/more of an item/);
    // The same line chosen twice counts as the sum.
    expect(() =>
      run([
        { orderItemId: 2, quantity: 1 },
        { orderItemId: 2, quantity: 2 },
      ]),
    ).toThrow(/more of an item/);
  });
});

describe("returnableQuantity", () => {
  it("is what is left and never negative", () => {
    expect(returnableQuantity({ quantity: 3, alreadyReturned: 1 })).toBe(2);
    expect(returnableQuantity({ quantity: 3, alreadyReturned: 5 })).toBe(0);
  });
});

describe("rounding never gives back more than was paid", () => {
  // A small deterministic random generator so a failure can be reproduced.
  function rng(seed: number) {
    let s = seed;
    return () => {
      s = (s * 1664525 + 1013904223) % 4294967296;
      return s / 4294967296;
    };
  }

  it("returning an order in random pieces adds up to exactly the items and their tax", () => {
    const rand = rng(42);
    const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

    for (let round = 0; round < 400; round++) {
      const lineCount = int(1, 5);
      const all: AmountLine[] = Array.from({ length: lineCount }, (_, i) => ({
        id: i + 1,
        unitPriceCents: int(100, 20000),
        quantity: int(1, 6),
        alreadyReturned: 0,
      }));
      const subtotal = all.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);
      const discount = rand() < 0.5 ? 0 : int(0, subtotal);
      const shipping = rand() < 0.4 ? 0 : int(0, 3000);
      const taxBase = subtotal - discount + shipping;
      const tax = Math.round(taxBase * (int(0, 1000) / 10000));
      const o: AmountOrder = {
        discountCents: discount,
        shippingCents: shipping,
        taxCents: tax,
        totalCents: subtotal - discount + shipping + tax,
      };

      // Return every unit, in random batches of random lines.
      const returned = new Map(all.map((l) => [l.id, 0]));
      let paidBack = 0;
      let remaining = all.reduce((s, l) => s + l.quantity, 0);
      while (remaining > 0) {
        const open = all.filter((l) => returned.get(l.id)! < l.quantity);
        const selection = open
          .filter(() => rand() < 0.6)
          .map((l) => ({ orderItemId: l.id, quantity: int(1, l.quantity - returned.get(l.id)!) }));
        if (selection.length === 0) selection.push({ orderItemId: open[0].id, quantity: 1 });

        const result = computeReturnAmounts({
          order: o,
          lines: all.map((l) => ({ ...l, alreadyReturned: returned.get(l.id)! })),
          selection,
          alreadyPaidBackCents: paidBack,
        });
        expect(result.capped).toBe(false);
        expect(result.totalCents).toBeGreaterThanOrEqual(0);
        paidBack += result.totalCents;
        for (const { orderItemId, quantity } of selection) {
          returned.set(orderItemId, returned.get(orderItemId)! + quantity);
          remaining -= quantity;
        }
        expect(paidBack).toBeLessThanOrEqual(o.totalCents);
      }

      // Everything returned: items minus discount plus the item share of the tax, exactly.
      const itemsNet = subtotal - discount;
      const itemsTax = itemsNet + shipping === 0 ? 0 : Math.min(tax, Math.round((tax * itemsNet) / (itemsNet + shipping)));
      expect(paidBack).toBe(itemsNet + itemsTax);
      // What is left is the shipping and its tax.
      expect(o.totalCents - paidBack).toBe(shipping + (tax - itemsTax));
    }
  });
});

describe("an order whose discount skipped the sale items", () => {
  // A $91.80 sale set (the code did not touch it) and two $28 tees, 10% off the tees only ($5.60),
  // $8 shipping and tax on the rest.
  const mixedOrder: AmountOrder = { discountCents: 560, shippingCents: 800, taxCents: 1202, totalCents: 16222 };
  const mixedLines: AmountLine[] = [
    { id: 1, unitPriceCents: 9180, quantity: 1, alreadyReturned: 0, discountApplies: false },
    { id: 2, unitPriceCents: 2800, quantity: 2, alreadyReturned: 0 },
  ];

  it("gives back a sale item's full price, with no share of the discount", () => {
    const result = computeReturnAmounts({
      order: mixedOrder,
      lines: mixedLines,
      selection: [{ orderItemId: 1, quantity: 1 }],
      alreadyPaidBackCents: 0,
    });
    expect(result.itemCents).toBe(9180);
    expect(result.discountCents).toBe(0);
  });

  it("takes the whole discount off the full-price lines", () => {
    const result = computeReturnAmounts({
      order: mixedOrder,
      lines: mixedLines,
      selection: [{ orderItemId: 2, quantity: 2 }],
      alreadyPaidBackCents: 0,
    });
    expect(result.itemCents).toBe(5600);
    expect(result.discountCents).toBe(560);
  });

  it("still adds up to exactly what was paid for the items, however they are returned", () => {
    const one = computeReturnAmounts({
      order: mixedOrder,
      lines: mixedLines,
      selection: [{ orderItemId: 1, quantity: 1 }],
      alreadyPaidBackCents: 0,
    });
    const rest = computeReturnAmounts({
      order: mixedOrder,
      lines: [{ ...mixedLines[0], alreadyReturned: 1 }, mixedLines[1]],
      selection: [{ orderItemId: 2, quantity: 2 }],
      refundShipping: true,
      alreadyPaidBackCents: one.totalCents,
    });
    expect(one.totalCents + rest.totalCents).toBe(mixedOrder.totalCents);
    expect(rest.capped).toBe(false);
  });

  it("treats a line with no flag as covered, as for every older order", () => {
    const result = computeReturnAmounts({
      order: { discountCents: 1000, shippingCents: 0, taxCents: 0, totalCents: 6000 },
      lines: [
        { id: 1, unitPriceCents: 4000, quantity: 1, alreadyReturned: 0 },
        { id: 2, unitPriceCents: 3000, quantity: 1, alreadyReturned: 0 },
      ],
      selection: [{ orderItemId: 1, quantity: 1 }],
      alreadyPaidBackCents: 0,
    });
    expect(result.discountCents).toBe(571); // 40/70 of $10.00
  });
});

describe("an order with a free bandana", () => {
  // Two $68 sets, one free bandana ($0 line) and two more bandanas at $18, a 10% code, no shipping or tax.
  const freeOrder: AmountOrder = { discountCents: 1720, shippingCents: 0, taxCents: 0, totalCents: 15480 };
  const freeLines: AmountLine[] = [
    { id: 1, unitPriceCents: 6800, quantity: 2, alreadyReturned: 0 },
    { id: 2, unitPriceCents: 0, quantity: 1, alreadyReturned: 0 },
    { id: 3, unitPriceCents: 1800, quantity: 2, alreadyReturned: 0 },
  ];

  it("gives back $0 for the free bandana", () => {
    const result = computeReturnAmounts({
      order: freeOrder,
      lines: freeLines,
      selection: [{ orderItemId: 2, quantity: 1 }],
      alreadyPaidBackCents: 0,
    });
    expect(result).toMatchObject({ itemCents: 0, discountCents: 0, taxCents: 0, totalCents: 0 });
  });

  it("takes no discount share for the free line, so the paid lines add up to what was paid", () => {
    const result = computeReturnAmounts({
      order: freeOrder,
      lines: freeLines,
      selection: [
        { orderItemId: 1, quantity: 2 },
        { orderItemId: 2, quantity: 1 },
        { orderItemId: 3, quantity: 2 },
      ],
      alreadyPaidBackCents: 0,
    });
    expect(result.totalCents).toBe(freeOrder.totalCents);
  });
});

describe("returnBlockedReasons", () => {
  const payments = ["paid", "partially_refunded", "refunded"];
  const fulfillments = ["unfulfilled", "on_hold", "shipped", "canceled"];
  for (const paymentStatus of payments) {
    for (const fulfillmentStatus of fulfillments) {
      it(`${paymentStatus} + ${fulfillmentStatus}`, () => {
        const expected = [
          ...(fulfillmentStatus !== "shipped" ? ["not_shipped"] : []),
          ...(paymentStatus === "refunded" ? ["refunded_in_full"] : []),
        ];
        expect(returnBlockedReasons({ paymentStatus, fulfillmentStatus })).toEqual(expected);
      });
    }
  }

  it("allows a shipped order that is paid or partly refunded", () => {
    expect(returnBlockedReasons({ paymentStatus: "paid", fulfillmentStatus: "shipped" })).toEqual([]);
    expect(returnBlockedReasons({ paymentStatus: "partially_refunded", fulfillmentStatus: "shipped" })).toEqual([]);
  });

  it("blocks a fully refunded shipped order", () => {
    expect(returnBlockedReasons({ paymentStatus: "refunded", fulfillmentStatus: "shipped" })).toEqual([
      "refunded_in_full",
    ]);
  });
});

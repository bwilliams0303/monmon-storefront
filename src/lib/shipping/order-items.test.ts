import { describe, expect, it } from "vitest";
import { selectReturned, type OrderLine } from "./order-items";

const line = (orderItemId: number, quantity: number): OrderLine => ({
  orderItemId,
  name: `Item ${orderItemId}`,
  quantity,
  weightOz: 10,
  lengthIn: 5,
  widthIn: 4,
  heightIn: 1,
});

describe("selectReturned", () => {
  const lines = [line(1, 2), line(2, 1), line(3, 5)];

  it("is the whole order when nothing was chosen", () => {
    expect(selectReturned(lines, null)).toEqual(lines);
  });

  it("keeps only the chosen lines, with the chosen quantities", () => {
    const result = selectReturned(lines, [
      { orderItemId: 3, quantity: 2 },
      { orderItemId: 1, quantity: 1 },
    ]);
    expect(result.map((l) => [l.orderItemId, l.quantity])).toEqual([
      [1, 1],
      [3, 2],
    ]);
  });

  it("never returns more than was ordered, and ignores lines that are not on the order", () => {
    const result = selectReturned(lines, [
      { orderItemId: 2, quantity: 9 },
      { orderItemId: 99, quantity: 1 },
    ]);
    expect(result.map((l) => [l.orderItemId, l.quantity])).toEqual([[2, 1]]);
  });

  it("adds up a line that is listed twice", () => {
    expect(selectReturned(lines, [{ orderItemId: 3, quantity: 2 }, { orderItemId: 3, quantity: 1 }])[0].quantity).toBe(3);
  });
});

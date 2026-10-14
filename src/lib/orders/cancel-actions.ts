"use server";

import { revalidatePath } from "next/cache";
import { requireCustomer } from "@/lib/auth/dal";
import { getCustomerOrder } from "@/lib/auth/orders";
import { getDb } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { consumeRateLimit, waitText } from "@/lib/rate-limit";
import { CANCEL_ORDER_LIMIT } from "@/lib/rate-limit/limits";
import { getStripe } from "@/lib/stripe";
import { cancelOrder } from "./cancel";

export type CancelOrderState = { error: string | null; message: string | null };

const failed = (error: string): CancelOrderState => ({ error, message: null });

/**
 * The "Cancel order" button on /account/orders/[id]. Only the signed-in owner can cancel:
 * the order is looked up through `getCustomerOrder`, which answers "not found" for someone
 * else's order. The window, the refund and every other rule are enforced by `cancelOrder`.
 */
export async function cancelOrderAction(
  _prev: CancelOrderState,
  formData: FormData,
): Promise<CancelOrderState> {
  const rawId = formData.get("orderId");
  const { customer } = await requireCustomer(
    `/account/orders/${encodeURIComponent(typeof rawId === "string" ? rawId : "")}`,
  );

  const db = getDb();
  const found = await getCustomerOrder(db, customer.id, rawId);
  if (!found) return failed("That order could not be found.");

  const limit = await consumeRateLimit(db, `cancel-order:${customer.id}`, CANCEL_ORDER_LIMIT);
  if (!limit.allowed) {
    return failed(`Too many attempts. Please try again in ${waitText(limit.retryAfterSeconds)}.`);
  }

  try {
    const result = await cancelOrder(found.order.id, { db, stripe: getStripe(), sendEmail });
    revalidatePath(`/account/orders/${found.order.id}`);
    revalidatePath("/account");
    return result.ok ? { error: null, message: result.message } : failed(result.error);
  } catch (error) {
    console.error(`Customer cancel of order ${found.order.id} failed`, error);
    return failed("Something went wrong on our side, and your order has not been changed. Please try again.");
  }
}

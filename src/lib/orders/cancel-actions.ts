"use server";

import { revalidatePath } from "next/cache";
import { reportError } from "@/lib/monitoring";
import { requireCustomer } from "@/lib/auth/dal";
import { getCustomerOrder } from "@/lib/auth/orders";
import { getDb } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { consumeRateLimit, waitText } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/rate-limit/client-ip";
import { CANCEL_ORDER_LIMIT } from "@/lib/rate-limit/limits";
import { getStripe } from "@/lib/stripe";
import { fail, ok, type ActionState } from "@/lib/forms/action-state";
import { cancelOrder } from "./cancel";
import { getOrderByViewToken } from "./view";


/** Rate-limits, cancels and turns the result into form state. The window, the refund and every other rule live in `cancelOrder`. */
async function runCancel(orderId: number, limitKey: string): Promise<ActionState> {
  const db = getDb();
  const limit = await consumeRateLimit(db, limitKey, CANCEL_ORDER_LIMIT);
  if (!limit.allowed) {
    return fail(`Too many attempts. Please try again in ${waitText(limit.retryAfterSeconds)}.`);
  }
  try {
    const result = await cancelOrder(orderId, { db, stripe: getStripe(), sendEmail });
    return result.ok ? ok(result.message) : fail(result.error);
  } catch (error) {
    reportError(error, { label: `Customer cancel of order ${orderId} failed` });
    return fail("Something went wrong on our side, and your order has not been changed. Please try again.");
  }
}

/**
 * The "Cancel order" button on /account/orders/[id]. Only the signed-in owner can cancel: the
 * order is looked up through `getCustomerOrder`, which answers "not found" for someone else's order.
 */
export async function cancelOrderAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rawId = formData.get("orderId");
  const { customer } = await requireCustomer(
    `/account/orders/${encodeURIComponent(typeof rawId === "string" ? rawId : "")}`,
  );

  const found = await getCustomerOrder(getDb(), customer.id, rawId);
  if (!found) return fail("That order could not be found.");

  const state = await runCancel(found.order.id, `cancel-order:${customer.id}`);
  revalidatePath(`/account/orders/${found.order.id}`);
  revalidatePath("/account");
  return state;
}

/**
 * The "Cancel order" button on the private link page /orders/[token], for GUEST orders only: the
 * link emailed to the customer is their way in, so the token is the authorization (it is the same
 * secret that already lets them see the order). An order that belongs to an account is refused
 * here: its owner signs in and cancels from the account. Limited per IP, since there is no account.
 */
export async function cancelGuestOrderAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rawToken = formData.get("token");
  const view = await getOrderByViewToken(getDb(), typeof rawToken === "string" ? rawToken : null);
  if (!view) return fail("That order could not be found.");
  if (view.order.customerId !== null) {
    return fail("This order belongs to an account. Please sign in to cancel it.");
  }

  const state = await runCancel(view.order.id, `cancel-guest:${await getClientIp()}`);
  revalidatePath(`/orders/${view.order.viewToken}`);
  return state;
}

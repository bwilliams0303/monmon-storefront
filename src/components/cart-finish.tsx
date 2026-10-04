"use client";

import { useEffect } from "react";
import { finishCheckoutAction } from "@/lib/checkout/actions";

/**
 * Cookies cannot be changed while a page renders, so the success page mounts
 * this to clear the cart and pending-checkout cookies through a Server Action.
 */
export function CartFinish({ sessionId }: { sessionId: string }) {
  useEffect(() => {
    void finishCheckoutAction(sessionId).catch(() => {});
  }, [sessionId]);
  return null;
}

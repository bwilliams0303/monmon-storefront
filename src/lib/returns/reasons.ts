// Return reasons and resolutions. Pure (no DB or server imports) so the schema, server code and the
// admin form can all import them.

export const RETURN_REASONS = ["changed_mind", "damaged", "wrong_item", "other"] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

export const RETURN_REASON_LABELS: Record<ReturnReason, string> = {
  changed_mind: "Changed their mind (unworn)",
  damaged: "Damaged item (our mistake)",
  wrong_item: "Wrong item sent (our mistake)",
  other: "Something else",
};

/** store_credit: the customer gets a one-time code. card_refund: money goes back to their card. */
export const RETURN_RESOLUTIONS = ["store_credit", "card_refund"] as const;
export type ReturnResolution = (typeof RETURN_RESOLUTIONS)[number];

export const RETURN_RESOLUTION_LABELS: Record<ReturnResolution, string> = {
  store_credit: "Store credit",
  card_refund: "Refund to card",
};

/** Our own mistakes: the only returns that may be refunded to the card, and where we pay the postage. */
export function isOurMistake(reason: ReturnReason): boolean {
  return reason === "damaged" || reason === "wrong_item";
}

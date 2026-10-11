// Pure helpers and Zod schemas for reviews (no server-only imports, so tests and client code can use them).
import { z } from "zod";

export const REVIEW_TITLE_MAX = 120;
export const REVIEW_BODY_MIN = 10;
export const REVIEW_BODY_MAX = 5000;
export const REVIEWS_PER_PAGE = 10;

const idSchema = z
  .string()
  .regex(/^[1-9]\d{0,9}$/)
  .transform(Number)
  .refine((n) => n <= 2_147_483_647);

/** What a review form sends. The order that proves the purchase is never sent: the server picks it. */
export const reviewInputSchema = z.object({
  productId: idSchema,
  rating: z
    .string()
    .regex(/^[1-5]$/, "Choose a rating from 1 to 5 stars.")
    .transform(Number),
  title: z
    .string()
    .trim()
    .max(REVIEW_TITLE_MAX, `Keep the title to ${REVIEW_TITLE_MAX} characters or fewer.`),
  body: z
    .string()
    .trim()
    .min(REVIEW_BODY_MIN, `Please write at least ${REVIEW_BODY_MIN} characters.`)
    .max(REVIEW_BODY_MAX, `Keep the review to ${REVIEW_BODY_MAX} characters or fewer.`),
});

export type ReviewInput = z.infer<typeof reviewInputSchema>;

/** `?reviews=3` -> 3; anything else -> 1. */
export function parseReviewsPage(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^[1-9]\d{0,3}$/.test(value)) return 1;
  return Number(value);
}

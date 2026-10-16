"use server";

import { z } from "zod";

export type JoinListState =
  | { status: "idle" }
  | { status: "joined" }
  | { status: "error"; message: string };

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

/**
 * The join-the-list form (src/components/join-list.tsx).
 *
 * TODO(redesign): placeholder. Validates the address but doesn't store it yet; the
 * newsletter task adds the table, rate limit and admin list.
 */
export async function joinList(_prev: JoinListState, formData: FormData): Promise<JoinListState> {
  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) {
    return { status: "error", message: "Enter an email address like name@example.com." };
  }
  return { status: "joined" };
}

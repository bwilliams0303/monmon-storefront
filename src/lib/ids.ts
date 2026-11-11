// Pure id and checkbox schemas shared by every form, route and cookie parser (no server-only
// imports, no "@/" aliases, so scripts, jobs, tests and client code can all use it).
import { z } from "zod";

/** The largest value a Postgres int4 column holds. A bigger id can never exist, so it is "not found". */
export const INT4_MAX = 2_147_483_647;

/** A positive int4 id from a form field or query value (strings are coerced to numbers). */
export const int4Id = z.coerce.number().int().positive().max(INT4_MAX);

/** A positive int4 id that must already be a number: strings and other junk are rejected, not coerced. */
export const int4Number = z.number().int().positive().max(INT4_MAX);

/** A positive int4 id written as plain digits (no sign, spaces or leading zeros), as a number. */
export function int4IdFromString(message?: string) {
  return z
    .string()
    .regex(/^[1-9]\d{0,9}$/, message)
    .transform(Number)
    .refine((n) => n <= INT4_MAX, message);
}

/** A form checkbox: "on" or "true" is true, anything else (including missing) is false. */
export const checkboxSchema = z.preprocess(
  (value) => value === "on" || value === "true",
  z.boolean(),
);

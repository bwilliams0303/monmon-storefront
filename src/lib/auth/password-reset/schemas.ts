import { z } from "zod";
import { CODE_LENGTH } from "./code";

const email = z
  .string()
  .trim()
  .min(1, "Enter your email address")
  .max(254, "Enter a valid email address")
  .pipe(z.email("Enter a valid email address"));

export const forgotSchema = z.object({ email });

export const PASSWORD_RULES =
  "Passwords need at least 8 characters, with an uppercase letter, a lowercase letter, a number and a symbol.";

export const resetSchema = z
  .object({
    email,
    // People paste codes with spaces or dashes ("1234 5678").
    code: z
      .string()
      .max(64)
      .transform((value) => value.replace(/[\s-]/g, ""))
      .pipe(
        z.string().regex(new RegExp(`^\\d{${CODE_LENGTH}}$`), `Enter the ${CODE_LENGTH}-digit code from the email`),
      ),
    password: z.string().min(8, PASSWORD_RULES).max(256, "That password is too long"),
    confirm: z.string().max(256),
  })
  .refine((value) => value.password === value.confirm, {
    path: ["confirm"],
    message: "The passwords do not match",
  });

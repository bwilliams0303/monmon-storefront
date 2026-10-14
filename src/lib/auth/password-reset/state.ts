/** What the forgot / reset forms show after a submit (the shape both server actions return). */
export type FormState = {
  status: "idle" | "sent" | "error";
  message?: string;
  fieldErrors?: Partial<Record<"email" | "code" | "password" | "confirm", string>>;
  /** Echoed back so the email field keeps what the person typed. Never passwords or codes. */
  email?: string;
};

export const IDLE: FormState = { status: "idle" };

export const REQUEST_SENT_MESSAGE =
  "If an account exists for that email, we sent a code. It expires in 15 minutes.";
export const INVALID_CODE_MESSAGE =
  "That code is not valid or has expired. Check the code, or request a new one.";
export const UNAVAILABLE_MESSAGE =
  "We could not reset your password right now. Please try again in a few minutes.";

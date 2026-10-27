import type { ContactField, ContactValues } from "./schema";

/** What the contact form shows. No "server-only": the form component imports the types. */
export type ContactState =
  | {
      status: "idle" | "error";
      /** A page-level message (or a summary line when there are field errors). */
      message?: string;
      fieldErrors: Partial<Record<ContactField, string>>;
      /** The text the person typed, put back into the form (photos are kept by the browser). */
      values: ContactValues;
      /** The signed form token to submit next time. */
      token: string;
    }
  | { status: "sent"; email: string; token: string };

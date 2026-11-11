"use server";

import type { ContactState } from "./state";
import { submitContact } from "./submit";

/**
 * The public contact form (src/components/contact/contact-form.tsx). Emails the owner's inbox; nothing
 * is stored. The flow and its spam defences live in submit.ts. Next.js's built-in Origin/Host check
 * already refuses cross-site posts to a server action.
 */
export async function sendContactMessageAction(_prev: ContactState, formData: FormData): Promise<ContactState> {
  return submitContact(formData);
}

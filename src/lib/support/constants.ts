// Shared by the contact form (browser), the server action and next.config.ts. No imports and no
// "server-only" on purpose: it is bundled into client code and loaded from the Next config.

export const CONTACT_TOPICS = [
  { value: "billing", label: "Billing or payment" },
  { value: "shipping", label: "Shipping and delivery" },
  { value: "damaged", label: "Item damaged or wrong" },
  { value: "returns", label: "Returns and exchanges" },
  { value: "sizing", label: "Sizing and product questions" },
  { value: "order", label: "Change or cancel an order" },
  { value: "account", label: "Account and privacy" },
  { value: "work-with-us", label: "Work with us" },
  { value: "other", label: "Something else" },
] as const;

export type ContactTopic = (typeof CONTACT_TOPICS)[number]["value"];

export function topicLabel(value: string): string | null {
  return CONTACT_TOPICS.find((topic) => topic.value === value)?.label ?? null;
}

export function isContactTopic(value: unknown): value is ContactTopic {
  return typeof value === "string" && CONTACT_TOPICS.some((topic) => topic.value === value);
}

export const LIMITS = {
  emailMax: 254,
  nameMax: 100,
  subjectMin: 3,
  subjectMax: 120,
  messageMin: 10,
  messageMax: 5000,
  /** Digits after "MM-". */
  orderDigitsMax: 10,
} as const;

export const MAX_PHOTOS = 3;
/** Server limit per photo. */
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
/**
 * Server limit for all photos together. The whole request must stay under the shared 4.5 MB body
 * limit (UPLOAD_BODY_LIMIT in src/lib/admin/catalog/upload-limits.ts): Lambda base64-encodes the
 * body, which adds a third, and rejects anything over 6 MB.
 */
export const MAX_PHOTOS_TOTAL_BYTES = 4 * 1024 * 1024;
/** What the browser aims for after downscaling (leaves room for multipart overhead). */
export const CLIENT_PHOTOS_TOTAL_BYTES = 3_500_000;
export const PHOTO_MAX_EDGE_PX = 2000;
export const PHOTO_JPEG_QUALITY = 0.85;
export const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp";


/** A form token younger than this was filled in too quickly to be a person. */
export const MIN_FILL_SECONDS = 3;
/** A form token older than this is stale; the page is re-issued a fresh one. */
export const MAX_TOKEN_AGE_SECONDS = 24 * 60 * 60;

export const REPLY_WINDOW = "3–5 business days";

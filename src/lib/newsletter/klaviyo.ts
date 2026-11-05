// Subscribes an email address to the Klaviyo list. Subscribe only: no retry queue, nothing stored.
// Errors never carry the address or Klaviyo's response text, only the HTTP status.

/** Klaviyo API revision this code was written against (developers.klaviyo.com/en/reference/api_overview). */
export const KLAVIYO_REVISION = "2026-10-15";
const API_URL = "https://a.klaviyo.com/api/profile-subscription-bulk-create-jobs";
const TIMEOUT_MS = 5000;

/** The consent source stored with the subscription in Klaviyo. */
export const LAUNCH_PAGE_SOURCE = "Launch page";

/** `status` is the HTTP status Klaviyo answered with, or 0 when it did not answer in time. */
export class KlaviyoError extends Error {
  constructor(readonly status: number) {
    super(status === 0 ? "Klaviyo did not answer" : `Klaviyo answered HTTP ${status}`);
    this.name = "KlaviyoError";
  }
}

/** A deployed stage (staging, production) has no Klaviyo key or list id: a sign-up must not be dropped quietly. */
export class NewsletterNotConfiguredError extends Error {
  constructor() {
    super("KLAVIYO_PRIVATE_KEY or KLAVIYO_LIST_ID is not set");
    this.name = "NewsletterNotConfiguredError";
  }
}

export function subscribeBody(listId: string, email: string, source: string) {
  return {
    data: {
      type: "profile-subscription-bulk-create-job",
      attributes: {
        custom_source: source,
        profiles: {
          data: [
            {
              type: "profile",
              attributes: {
                email,
                subscriptions: { email: { marketing: { consent: "SUBSCRIBED" } } },
              },
            },
          ],
        },
      },
      relationships: { list: { data: { type: "list", id: listId } } },
    },
  };
}

type Options = {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
};

/**
 * Adds `email` to the list with marketing consent. Throws KlaviyoError when Klaviyo does not accept
 * it, NewsletterNotConfiguredError when a deployed stage has no key or list id. Without a key in
 * development (APP_STAGE unset or "development") it logs that nothing was sent and succeeds, so the
 * page can be tried on a laptop without creating anyone in Klaviyo.
 */
export async function subscribeToList(email: string, options: Options = {}): Promise<void> {
  const env = options.env ?? process.env;
  const apiKey = env.KLAVIYO_PRIVATE_KEY?.trim();
  const listId = env.KLAVIYO_LIST_ID?.trim();

  if (!apiKey || !listId) {
    if (!env.APP_STAGE || env.APP_STAGE === "development") {
      console.log("[newsletter] (not sent: no Klaviyo key or list id in development)");
      return;
    }
    throw new NewsletterNotConfiguredError();
  }

  let status: number;
  try {
    const response = await (options.fetchImpl ?? fetch)(API_URL, {
      method: "POST",
      headers: {
        Authorization: `Klaviyo-API-Key ${apiKey}`,
        revision: KLAVIYO_REVISION,
        accept: "application/vnd.api+json",
        "content-type": "application/vnd.api+json",
      },
      body: JSON.stringify(subscribeBody(listId, email, LAUNCH_PAGE_SOURCE)),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
  } catch {
    throw new KlaviyoError(0);
  }
  if (status !== 202) throw new KlaviyoError(status);
}

// Talks to Klaviyo. Also used by the per-minute job (src/jobs/expire-holds.ts), which runs outside
// Next.js, so this file must not import "server-only" modules or use the "@/" alias.

/** Klaviyo API revision this code was written against (developers.klaviyo.com/en/reference/api_overview). */
export const KLAVIYO_REVISION = "2026-10-15";
const API_BASE = "https://a.klaviyo.com";
const TIMEOUT_MS = 5000;

/** The consent source stored with the subscription in Klaviyo. */
export type NewsletterSource = "Website footer" | "About page" | "Account sign-up" | "Admin removal";

/** What the rest of the site uses. Tests pass a fake. Both methods throw KlaviyoError when Klaviyo does not accept the call. */
export interface NewsletterClient {
  subscribe(email: string, source: NewsletterSource): Promise<void>;
  unsubscribe(email: string): Promise<void>;
}

/** Never carries the address or Klaviyo's response text, only the HTTP status (0 = no answer). */
export class KlaviyoError extends Error {
  constructor(
    readonly status: number,
    readonly retryable: boolean,
  ) {
    super(status === 0 ? "Klaviyo did not answer" : `Klaviyo answered HTTP ${status}`);
    this.name = "KlaviyoError";
  }
}

/** 429 and 5xx (and no answer at all) are worth trying again; any other 4xx will fail the same way every time. */
export function isRetryableStatus(status: number): boolean {
  return status === 0 || status === 429 || status >= 500;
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

export function unsubscribeBody(listId: string, email: string) {
  return {
    data: {
      type: "profile-subscription-bulk-delete-job",
      attributes: {
        profiles: {
          data: [
            {
              type: "profile",
              attributes: {
                email,
                subscriptions: { email: { marketing: { consent: "UNSUBSCRIBED" } } },
              },
            },
          ],
        },
      },
      relationships: { list: { data: { type: "list", id: listId } } },
    },
  };
}

export function createKlaviyoClient(options: {
  apiKey: string;
  listId: string;
  fetchImpl?: typeof fetch;
}): NewsletterClient {
  const doFetch = options.fetchImpl ?? fetch;

  async function post(path: string, body: unknown): Promise<void> {
    let status: number;
    try {
      const response = await doFetch(`${API_BASE}${path}`, {
        method: "POST",
        headers: {
          Authorization: `Klaviyo-API-Key ${options.apiKey}`,
          revision: KLAVIYO_REVISION,
          accept: "application/vnd.api+json",
          "content-type": "application/vnd.api+json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
    } catch {
      throw new KlaviyoError(0, true);
    }
    if (status !== 202) throw new KlaviyoError(status, isRetryableStatus(status));
  }

  return {
    subscribe: (email, source) =>
      post("/api/profile-subscription-bulk-create-jobs", subscribeBody(options.listId, email, source)),
    unsubscribe: (email) =>
      post("/api/profile-subscription-bulk-delete-jobs", unsubscribeBody(options.listId, email)),
  };
}

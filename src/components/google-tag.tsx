import { isIndexable } from "@/lib/stage";

/** The Google Tag Manager container for the ad campaigns (owner, 2026-11-22). */
export const GOOGLE_TAG_ID = "GTM-5L6K4GTG";

// The owner's snippet, plus Tag Manager's own start event ("gtm.js"): without it the container's
// page-view triggers never fire.
const INIT = `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
dataLayer.push({'gtm.start': new Date().getTime(), event: 'gtm.js'});
gtag('js', new Date());`;

/**
 * Goes first in <head> on every page. Production only, so test traffic from staging and local
 * development never reaches the ad account; the CSP allows Google on production only as well
 * (src/lib/security-headers.ts).
 */
export function GoogleTag() {
  if (!isIndexable()) return null;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: INIT }} />
      <script async src={`https://www.googletagmanager.com/gtm.js?id=${GOOGLE_TAG_ID}`} />
    </>
  );
}

import { BlackFridayPopup } from "@/components/black-friday-popup";
import { WelcomeOffer } from "@/components/welcome-offer";
import { BLACK_FRIDAY, blackFridayActive } from "@/lib/black-friday";

/**
 * The one popup a visitor can get. During the Black Friday sale (src/lib/black-friday.ts) it is the
 * sale popup, for everyone, signed in or not, and the create-an-account popup is off. After the
 * sale the account popup is back by itself. The root layout renders per request, so the date is
 * checked on every page load.
 */
export function SitePopup() {
  if (blackFridayActive()) {
    return <BlackFridayPopup code={BLACK_FRIDAY.code} percentOff={BLACK_FRIDAY.percentOff} endsLabel={BLACK_FRIDAY.endsLabel} />;
  }
  return <WelcomeOffer />;
}

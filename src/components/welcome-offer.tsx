import { WelcomePopup } from "@/components/welcome-popup";
import { hasSessionCookie } from "@/lib/auth/dal";
import { STORE_CONFIG } from "@/lib/store-config";

/**
 * The "create an account for 10% off" popup, for visitors who are not signed in. The root layout is
 * already rendered per request and the header reads the same cheap session-cookie check, so this
 * adds no new dynamic rendering and needs no extra endpoint: a signed-in visitor simply never
 * gets the popup in the page at all.
 */
export async function WelcomeOffer() {
  if (await hasSessionCookie()) return null;
  return <WelcomePopup percentOff={STORE_CONFIG.welcomeOfferPercentOff} />;
}

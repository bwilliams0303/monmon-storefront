// Is production in PRELAUNCH mode?
//
// While true, the production site is ONLY a signup page ("Join the list") plus the policy pages.
// SST sets PRELAUNCH=true on production's web function (no other stage gets it) and src/proxy.ts
// then redirects every other page to the home page and refuses every server action and every
// POST except /api/join and the Stripe webhook. Nothing else is reachable, whatever the URL.
//
// THIS FILE EXISTS ONLY ON THE PRELAUNCH BRANCH, cut from `main`. When the real store launches,
// the merge from `development` must keep development's full store and remove this mode (or set
// this constant to false). See docs/DEPLOYMENT.md, "Prelaunch mode".
export const productionPrelaunch = true;

/** Environment variables for the web function: only production, while prelaunch, sets one. */
export const prelaunchEnvironment: Record<string, string> =
  $app.stage === "production" && productionPrelaunch ? { PRELAUNCH: "true" } : {};

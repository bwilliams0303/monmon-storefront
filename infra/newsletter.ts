// Klaviyo list that sign-ups go to (not a secret). Production gets the real list; every other stage
// (staging and personal dev stages) uses the testing list, so test sign-ups never reach customers.
// The matching KlaviyoPrivateKey secret is in infra/secrets.ts and must be set per stage first.
export const klaviyoListId = $app.stage === "production" ? "TRuLpg" : "Ym3pgi";

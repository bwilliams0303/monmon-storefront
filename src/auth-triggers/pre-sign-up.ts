import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { loadSecrets } from "../lib/secrets/load.ts";
import { createCognitoDirectory, handlePreSignUp, parseAdminEmails } from "./link-accounts";

const directory = createCognitoDirectory(new CognitoIdentityProviderClient({}));

export const handler = async (event: unknown) => {
  await loadSecrets();
  return handlePreSignUp(event, { directory, adminEmails: parseAdminEmails(process.env.ADMIN_EMAILS) });
};

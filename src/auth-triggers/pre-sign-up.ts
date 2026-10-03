import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { createCognitoDirectory, handlePreSignUp, parseAdminEmails } from "./link-accounts";

const directory = createCognitoDirectory(new CognitoIdentityProviderClient({}));

export const handler = (event: unknown) =>
  handlePreSignUp(event, { directory, adminEmails: parseAdminEmails(process.env.ADMIN_EMAILS) });

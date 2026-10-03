import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import {
  createCognitoDirectory,
  handlePostConfirmation,
  parseAdminEmails,
} from "./link-accounts";

const directory = createCognitoDirectory(new CognitoIdentityProviderClient({}));

export const handler = (event: unknown) =>
  handlePostConfirmation(event, {
    directory,
    adminEmails: parseAdminEmails(process.env.ADMIN_EMAILS),
  });

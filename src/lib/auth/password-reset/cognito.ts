import {
  AdminSetUserPasswordCommand,
  AdminUserGlobalSignOutCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
} from "@aws-sdk/client-cognito-identity-provider";

export type ResetUser = {
  username: string;
  /** A local user with a password (status CONFIRMED); Google-only profiles are EXTERNAL_PROVIDER. */
  native: boolean;
};

/** What the reset flow needs from Cognito (faked in tests). */
export interface ResetIdentityProvider {
  findUsersByEmail(email: string): Promise<ResetUser[]>;
  /** Sets a permanent password. Throws PasswordPolicyError when Cognito rejects it. */
  setPassword(username: string, password: string): Promise<void>;
  signOutEverywhere(username: string): Promise<void>;
}

export class PasswordPolicyError extends Error {
  constructor() {
    super("Password does not meet the user pool policy");
    this.name = "PasswordPolicyError";
  }
}

/** Escapes a value for a ListUsers filter string: backslash and double quote. */
export function escapeFilterValue(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

export function createCognitoResetAdapter(
  client: Pick<CognitoIdentityProviderClient, "send">,
  userPoolId: string,
): ResetIdentityProvider {
  return {
    async findUsersByEmail(email) {
      const response = await client.send(
        new ListUsersCommand({
          UserPoolId: userPoolId,
          Filter: `email = "${escapeFilterValue(email)}"`,
          Limit: 10,
        }),
      );
      const users: ResetUser[] = [];
      for (const user of response.Users ?? []) {
        if (user.Username) users.push({ username: user.Username, native: user.UserStatus === "CONFIRMED" });
      }
      return users;
    },

    async setPassword(username, password) {
      try {
        await client.send(
          new AdminSetUserPasswordCommand({
            UserPoolId: userPoolId,
            Username: username,
            Password: password,
            Permanent: true,
          }),
        );
      } catch (error) {
        if (error instanceof Error && error.name === "InvalidPasswordException") {
          throw new PasswordPolicyError();
        }
        throw error;
      }
    },

    async signOutEverywhere(username) {
      await client.send(new AdminUserGlobalSignOutCommand({ UserPoolId: userPoolId, Username: username }));
    },
  };
}

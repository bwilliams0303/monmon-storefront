// Cognito trigger logic that keeps ONE user per verified email.
//
// Cognito's model: a "native" user (email/password, username = a UUID) can have
// external identities linked to it with AdminLinkProviderForUser. The
// destination is always the native user; the source is the external identity
// (ProviderName "Google", ProviderAttributeName "Cognito_Subject", value = the
// Google sub). After linking, signing in with Google resolves to the native user
// (and its `sub`). A Google identity that has ALREADY signed in has its own
// `Google_<sub>` profile (status EXTERNAL_PROVIDER) and cannot be linked until
// that profile is deleted.
//
// Two orders:
//  1. Native user first, then Google: the pre-signup trigger fires for the new
//     Google identity (PreSignUp_ExternalProvider). We link it to the existing
//     verified native user before Cognito creates a profile for it.
//  2. Google first, then email/password: the native user does not exist yet at
//     pre-signup, and its email is not yet proven, so we must NOT merge there
//     (anyone can start a sign-up with someone else's address). Once the
//     address is confirmed (PostConfirmation_ConfirmSignUp) we delete the
//     Google_ profile and link that Google identity to the new native user.
//     The `sub` changes in this order; the app re-keys its customer row by
//     verified email (src/lib/auth/customer.ts).
//
// Only Google (always verified) and confirmed native users are merged. Admin
// emails are never merged so an admin's Google_ profile (and its `admin` group
// membership) stays a separate, Google-only user.
//
// This file runs in a Lambda: it must not import `server-only` modules.
import {
  AdminDeleteUserCommand,
  AdminLinkProviderForUserCommand,
  ListUsersCommand,
  type CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";
import { z } from "zod";

const GOOGLE_PREFIX = "Google_";

export type DirectoryUser = {
  username: string;
  status: string;
  attributes: Record<string, string>;
};

/** The few Cognito calls the triggers need (easy to fake in tests). */
export type UserDirectory = {
  findUsersByEmail(userPoolId: string, email: string): Promise<DirectoryUser[]>;
  linkGoogle(userPoolId: string, nativeUsername: string, googleSub: string): Promise<void>;
  deleteUser(userPoolId: string, username: string): Promise<void>;
};

export type TriggerDeps = {
  directory: UserDirectory;
  /** Lowercase admin emails; these are never merged. */
  adminEmails: ReadonlySet<string>;
};

const eventSchema = z.object({
  triggerSource: z.string(),
  userPoolId: z.string().min(1),
  userName: z.string().min(1),
  request: z.object({
    userAttributes: z.record(z.string(), z.string()),
  }),
});

// The email goes into a ListUsers filter string, so keep quotes and backslashes out.
const emailSchema = z
  .email()
  .refine((value) => !/["\\]/.test(value), "unsupported characters");

export function parseAdminEmails(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function createCognitoDirectory(
  client: Pick<CognitoIdentityProviderClient, "send">,
): UserDirectory {
  return {
    async findUsersByEmail(userPoolId, email) {
      // Attribute filters are exact and case-sensitive: try the address as given and lowercased.
      const variants = [...new Set([email, email.toLowerCase()])];
      const found = new Map<string, DirectoryUser>();
      for (const variant of variants) {
        const result = await client.send(
          new ListUsersCommand({
            UserPoolId: userPoolId,
            Filter: `email = "${variant}"`,
            Limit: 10,
          }),
        );
        for (const user of result.Users ?? []) {
          if (!user.Username) continue;
          found.set(user.Username, {
            username: user.Username,
            status: user.UserStatus ?? "",
            attributes: Object.fromEntries(
              (user.Attributes ?? []).flatMap((a) =>
                a.Name && a.Value !== undefined ? [[a.Name, a.Value]] : [],
              ),
            ),
          });
        }
      }
      return [...found.values()];
    },
    async linkGoogle(userPoolId, nativeUsername, googleSub) {
      await client.send(
        new AdminLinkProviderForUserCommand({
          UserPoolId: userPoolId,
          DestinationUser: { ProviderName: "Cognito", ProviderAttributeValue: nativeUsername },
          SourceUser: {
            ProviderName: "Google",
            ProviderAttributeName: "Cognito_Subject",
            ProviderAttributeValue: googleSub,
          },
        }),
      );
    },
    async deleteUser(userPoolId, username) {
      await client.send(new AdminDeleteUserCommand({ UserPoolId: userPoolId, Username: username }));
    },
  };
}

function isGoogleUsername(username: string): boolean {
  return username.toLowerCase().startsWith(GOOGLE_PREFIX.toLowerCase());
}

/** A password user whose address was confirmed through Cognito. */
function isVerifiedNativeUser(user: DirectoryUser): boolean {
  return (
    user.status === "CONFIRMED" &&
    !isGoogleUsername(user.username) &&
    user.attributes.email_verified === "true"
  );
}

/** A Google_ profile that has signed in before and can be re-linked after deleting it. */
function isVerifiedGoogleProfile(user: DirectoryUser): boolean {
  return (
    user.status === "EXTERNAL_PROVIDER" &&
    isGoogleUsername(user.username) &&
    user.attributes.email_verified === "true"
  );
}

function readEvent(event: unknown) {
  const parsed = eventSchema.parse(event);
  const attributes = parsed.request.userAttributes;
  const email = emailSchema.safeParse(attributes.email);
  return {
    triggerSource: parsed.triggerSource,
    userPoolId: parsed.userPoolId,
    userName: parsed.userName,
    email: email.success ? email.data : null,
    emailVerified: attributes.email_verified === "true",
  };
}

/**
 * PreSignUp: a Google identity signs in for the first time. If a verified
 * native user with the same email exists, link Google to it (order 1).
 * Always returns the event unchanged. Errors propagate so sign-in fails loudly
 * instead of silently creating a duplicate user.
 */
export async function handlePreSignUp<T>(event: T, deps: TriggerDeps): Promise<T> {
  const e = readEvent(event);
  if (e.triggerSource !== "PreSignUp_ExternalProvider") return event;
  if (!isGoogleUsername(e.userName)) return event; // only providers that guarantee a verified email
  if (!e.email || !e.emailVerified) return event;
  if (deps.adminEmails.has(e.email.toLowerCase())) return event;

  const natives = (await deps.directory.findUsersByEmail(e.userPoolId, e.email)).filter(
    isVerifiedNativeUser,
  );
  if (natives.length === 0) return event;
  if (natives.length > 1) {
    throw new Error("Ambiguous account: several verified users share this email");
  }

  await deps.directory.linkGoogle(
    e.userPoolId,
    natives[0].username,
    e.userName.slice(GOOGLE_PREFIX.length),
  );
  return event;
}

/**
 * PostConfirmation: a native user just proved their email by code. If a
 * Google profile with the same verified email already exists, fold it into
 * the native user (order 2). Always returns the event unchanged.
 */
export async function handlePostConfirmation<T>(event: T, deps: TriggerDeps): Promise<T> {
  const e = readEvent(event);
  if (e.triggerSource !== "PostConfirmation_ConfirmSignUp") return event;
  if (isGoogleUsername(e.userName)) return event;
  if (!e.email || !e.emailVerified) return event;
  if (deps.adminEmails.has(e.email.toLowerCase())) return event;

  const users = await deps.directory.findUsersByEmail(e.userPoolId, e.email);
  for (const googleUser of users.filter(isVerifiedGoogleProfile)) {
    // An existing external profile can only be linked after it is deleted.
    await deps.directory.deleteUser(e.userPoolId, googleUser.username);
    await deps.directory.linkGoogle(
      e.userPoolId,
      e.userName,
      googleUser.username.slice(GOOGLE_PREFIX.length),
    );
  }
  return event;
}

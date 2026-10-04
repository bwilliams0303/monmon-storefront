import { z } from "zod";
import { ADMIN_GROUP } from "./constants";

export type IdentityProvider = "Google" | "Cognito";

export type Session = {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  groups: string[];
  /**
   * "Google" only for a pure Google profile (username `Google_<sub>`). A user
   * that was merged with an email/password account signs in as a native user,
   * so it counts as "Cognito" (admins are never merged, see the triggers).
   */
  identityProvider: IdentityProvider;
};

const claimsSchema = z.object({
  sub: z.string().min(1),
  email: z.string().min(1),
  email_verified: z.union([z.boolean(), z.enum(["true", "false"])]).optional(),
  name: z.string().optional(),
  "cognito:username": z.string().optional(),
  "cognito:groups": z.array(z.string()).optional(),
  identities: z.array(z.object({ providerName: z.string() })).optional(),
});

/** Maps already-verified ID token claims to a Session (null if they are not the shape we expect). */
export function sessionFromClaims(claims: unknown): Session | null {
  const parsed = claimsSchema.safeParse(claims);
  if (!parsed.success) return null;
  const c = parsed.data;
  const isGoogle =
    (c["cognito:username"] ?? "").toLowerCase().startsWith("google_") &&
    (c.identities ?? []).some((identity) => identity.providerName === "Google");
  return {
    sub: c.sub,
    email: c.email,
    emailVerified: c.email_verified === true || c.email_verified === "true",
    name: c.name ?? null,
    groups: c["cognito:groups"] ?? [],
    identityProvider: isGoogle ? "Google" : "Cognito",
  };
}

/**
 * Admin = Google sign-in AND verified email on the allow-list AND `admin`
 * group membership. All three must hold.
 */
export function isAdminSession(session: Session, allowList: readonly string[]): boolean {
  return (
    session.identityProvider === "Google" &&
    session.emailVerified &&
    allowList.includes(session.email.trim().toLowerCase()) &&
    session.groups.includes(ADMIN_GROUP)
  );
}

import { describe, expect, it, vi } from "vitest";
import {
  createCognitoDirectory,
  handlePostConfirmation,
  handlePreSignUp,
  parseAdminEmails,
  type DirectoryUser,
  type UserDirectory,
} from "./link-accounts";

const POOL = "us-west-2_TEST";

/** In-memory pool that mimics the bits of Cognito the triggers depend on. */
function fakePool(initial: DirectoryUser[] = []) {
  const users = new Map(initial.map((u) => [u.username, u]));
  /** Google sub -> native username */
  const links = new Map<string, string>();
  const directory: UserDirectory = {
    findUsersByEmail: vi.fn(async (_pool, email) =>
      [...users.values()].filter(
        (u) => u.attributes.email?.toLowerCase() === email.toLowerCase(),
      ),
    ),
    linkGoogle: vi.fn(async (_pool, native, sub) => {
      if (!users.has(native)) throw new Error("destination user does not exist");
      if (users.has(`Google_${sub}`)) throw new Error("source profile already exists");
      links.set(sub, native);
    }),
    deleteUser: vi.fn(async (_pool, username) => {
      users.delete(username);
    }),
  };
  return { users, links, directory };
}

const native = (username: string, email: string, over: Partial<DirectoryUser> = {}): DirectoryUser => ({
  username,
  status: "CONFIRMED",
  attributes: { email, email_verified: "true" },
  ...over,
});

const googleProfile = (sub: string, email: string, verified = "true"): DirectoryUser => ({
  username: `Google_${sub}`,
  status: "EXTERNAL_PROVIDER",
  attributes: { email, email_verified: verified },
});

function event(
  triggerSource: string,
  userName: string,
  attributes: Record<string, string>,
) {
  return {
    triggerSource,
    userPoolId: POOL,
    userName,
    request: { userAttributes: attributes },
    response: {},
  };
}

const googleSignIn = (sub: string, email: string, verified = "true") =>
  event("PreSignUp_ExternalProvider", `Google_${sub}`, { email, email_verified: verified });

const confirmed = (username: string, email: string, verified = "true") =>
  event("PostConfirmation_ConfirmSignUp", username, { email, email_verified: verified });

const noAdmins = new Set<string>();

describe("native user first, then Google (pre-signup)", () => {
  it("links the new Google identity to the existing verified native user", async () => {
    const pool = fakePool([native("uuid-1", "a@example.com")]);
    const e = googleSignIn("g-123", "a@example.com");
    const result = await handlePreSignUp(e, { directory: pool.directory, adminEmails: noAdmins });
    expect(result).toBe(e);
    expect(pool.links.get("g-123")).toBe("uuid-1");
    expect(pool.directory.linkGoogle).toHaveBeenCalledWith(POOL, "uuid-1", "g-123");
  });

  it("matches the email case-insensitively", async () => {
    const pool = fakePool([native("uuid-1", "A@Example.com")]);
    await handlePreSignUp(googleSignIn("g-1", "a@example.com"), {
      directory: pool.directory,
      adminEmails: noAdmins,
    });
    expect(pool.links.get("g-1")).toBe("uuid-1");
  });

  it("does nothing when no native user exists", async () => {
    const pool = fakePool();
    await handlePreSignUp(googleSignIn("g-1", "a@example.com"), {
      directory: pool.directory,
      adminEmails: noAdmins,
    });
    expect(pool.directory.linkGoogle).not.toHaveBeenCalled();
  });

  it("does not link when the Google email is not verified", async () => {
    const pool = fakePool([native("uuid-1", "a@example.com")]);
    await handlePreSignUp(googleSignIn("g-1", "a@example.com", "false"), {
      directory: pool.directory,
      adminEmails: noAdmins,
    });
    expect(pool.directory.findUsersByEmail).not.toHaveBeenCalled();
    expect(pool.directory.linkGoogle).not.toHaveBeenCalled();
  });

  it("does not link to a native user whose email is unverified or unconfirmed", async () => {
    for (const user of [
      native("u-a", "a@example.com", { attributes: { email: "a@example.com", email_verified: "false" } }),
      native("u-b", "a@example.com", { status: "UNCONFIRMED" }),
    ]) {
      const pool = fakePool([user]);
      await handlePreSignUp(googleSignIn("g-1", "a@example.com"), {
        directory: pool.directory,
        adminEmails: noAdmins,
      });
      expect(pool.directory.linkGoogle).not.toHaveBeenCalled();
    }
  });

  it("ignores other providers and plain sign-ups", async () => {
    const pool = fakePool([native("uuid-1", "a@example.com")]);
    const deps = { directory: pool.directory, adminEmails: noAdmins };
    await handlePreSignUp(
      event("PreSignUp_ExternalProvider", "Facebook_9", { email: "a@example.com", email_verified: "true" }),
      deps,
    );
    await handlePreSignUp(
      event("PreSignUp_SignUp", "a@example.com", { email: "a@example.com", email_verified: "true" }),
      deps,
    );
    expect(pool.directory.linkGoogle).not.toHaveBeenCalled();
  });

  it("never merges an admin email", async () => {
    const pool = fakePool([native("uuid-1", "boss@example.com")]);
    await handlePreSignUp(googleSignIn("g-1", "Boss@example.com"), {
      directory: pool.directory,
      adminEmails: parseAdminEmails(" boss@example.com , other@example.com"),
    });
    expect(pool.directory.linkGoogle).not.toHaveBeenCalled();
  });

  it("fails loudly (no silent duplicate) when the directory call fails", async () => {
    const pool = fakePool([native("uuid-1", "a@example.com")]);
    vi.mocked(pool.directory.linkGoogle).mockRejectedValueOnce(new Error("boom"));
    await expect(
      handlePreSignUp(googleSignIn("g-1", "a@example.com"), {
        directory: pool.directory,
        adminEmails: noAdmins,
      }),
    ).rejects.toThrow("boom");
  });

  it("rejects malformed events and refuses filter-injection emails", async () => {
    const pool = fakePool();
    const deps = { directory: pool.directory, adminEmails: noAdmins };
    await expect(handlePreSignUp({ nope: true }, deps)).rejects.toThrow();
    await handlePreSignUp(googleSignIn("g-1", 'x" or email ^= "'), deps);
    expect(pool.directory.findUsersByEmail).not.toHaveBeenCalled();
  });
});

describe("Google first, then email/password (post-confirmation)", () => {
  it("folds the existing Google profile into the newly confirmed native user", async () => {
    const pool = fakePool([googleProfile("g-123", "a@example.com"), native("uuid-9", "a@example.com")]);
    await handlePostConfirmation(confirmed("uuid-9", "a@example.com"), {
      directory: pool.directory,
      adminEmails: noAdmins,
    });
    expect(pool.users.has("Google_g-123")).toBe(false);
    expect(pool.links.get("g-123")).toBe("uuid-9");
    // Delete must come before link: an existing profile cannot be linked.
    const order = [
      vi.mocked(pool.directory.deleteUser).mock.invocationCallOrder[0],
      vi.mocked(pool.directory.linkGoogle).mock.invocationCallOrder[0],
    ];
    expect(order[0]).toBeLessThan(order[1]);
  });

  it("does nothing when there is no Google profile", async () => {
    const pool = fakePool([native("uuid-9", "a@example.com")]);
    await handlePostConfirmation(confirmed("uuid-9", "a@example.com"), {
      directory: pool.directory,
      adminEmails: noAdmins,
    });
    expect(pool.directory.deleteUser).not.toHaveBeenCalled();
    expect(pool.directory.linkGoogle).not.toHaveBeenCalled();
  });

  it("does not merge when the confirmed email is not verified", async () => {
    const pool = fakePool([googleProfile("g-1", "a@example.com")]);
    await handlePostConfirmation(confirmed("uuid-9", "a@example.com", "false"), {
      directory: pool.directory,
      adminEmails: noAdmins,
    });
    expect(pool.directory.deleteUser).not.toHaveBeenCalled();
  });

  it("does not touch a Google profile whose email is unverified", async () => {
    const pool = fakePool([googleProfile("g-1", "a@example.com", "false")]);
    await handlePostConfirmation(confirmed("uuid-9", "a@example.com"), {
      directory: pool.directory,
      adminEmails: noAdmins,
    });
    expect(pool.directory.deleteUser).not.toHaveBeenCalled();
  });

  it("only runs on sign-up confirmation, never on password reset or sign-up itself", async () => {
    const pool = fakePool([googleProfile("g-1", "a@example.com")]);
    const deps = { directory: pool.directory, adminEmails: noAdmins };
    await handlePostConfirmation(
      event("PostConfirmation_ConfirmForgotPassword", "uuid-9", { email: "a@example.com", email_verified: "true" }),
      deps,
    );
    await handlePostConfirmation(
      event("PreSignUp_SignUp", "uuid-9", { email: "a@example.com", email_verified: "true" }),
      deps,
    );
    expect(pool.directory.deleteUser).not.toHaveBeenCalled();
  });

  it("never merges an admin email (keeps the Google-only admin user and its group)", async () => {
    const pool = fakePool([googleProfile("g-1", "boss@example.com")]);
    await handlePostConfirmation(confirmed("uuid-9", "boss@example.com"), {
      directory: pool.directory,
      adminEmails: new Set(["boss@example.com"]),
    });
    expect(pool.users.has("Google_g-1")).toBe(true);
  });
});

describe("createCognitoDirectory", () => {
  it("lists by exact email (as given and lowercased) and maps the user shape", async () => {
    const send = vi.fn(async (command: { input: { Filter?: string } }) => ({
      Users: [
        {
          Username: command.input.Filter === 'email = "a@example.com"' ? "uuid-1" : "uuid-2",
          UserStatus: "CONFIRMED",
          Attributes: [
            { Name: "email", Value: "a@example.com" },
            { Name: "email_verified", Value: "true" },
          ],
        },
      ],
    }));
    const dir = createCognitoDirectory({ send } as never);
    const users = await dir.findUsersByEmail(POOL, "A@example.com");
    expect(send).toHaveBeenCalledTimes(2);
    expect(users.map((u) => u.username).sort()).toEqual(["uuid-1", "uuid-2"]);
    expect(users[0].attributes.email_verified).toBe("true");
  });

  it("links with the native user as destination and Google as the source", async () => {
    const send = vi.fn(async () => ({}));
    await createCognitoDirectory({ send } as never).linkGoogle(POOL, "uuid-1", "g-123");
    const input = (send.mock.calls[0] as unknown as [{ input: unknown }])[0].input;
    expect(input).toEqual({
      UserPoolId: POOL,
      DestinationUser: { ProviderName: "Cognito", ProviderAttributeValue: "uuid-1" },
      SourceUser: {
        ProviderName: "Google",
        ProviderAttributeName: "Cognito_Subject",
        ProviderAttributeValue: "g-123",
      },
    });
  });
});

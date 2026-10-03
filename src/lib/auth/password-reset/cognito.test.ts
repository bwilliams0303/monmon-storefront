import { describe, expect, it, vi } from "vitest";
import {
  AdminSetUserPasswordCommand,
  AdminUserGlobalSignOutCommand,
  ListUsersCommand,
  type CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";
import { createCognitoResetAdapter, escapeFilterValue, PasswordPolicyError } from "./cognito";

function adapterWith(send: (command: unknown) => Promise<unknown>) {
  const client = { send: vi.fn(send) } as unknown as Pick<CognitoIdentityProviderClient, "send"> & {
    send: ReturnType<typeof vi.fn>;
  };
  return { client, adapter: createCognitoResetAdapter(client, "us-west-2_POOL") };
}

describe("escapeFilterValue", () => {
  it("escapes double quotes and backslashes", () => {
    expect(escapeFilterValue('a"b')).toBe('a\\"b');
    expect(escapeFilterValue("a\\b")).toBe("a\\\\b");
    expect(escapeFilterValue('x\\"')).toBe('x\\\\\\"');
    expect(escapeFilterValue("plain@example.com")).toBe("plain@example.com");
  });
});

describe("findUsersByEmail", () => {
  it("filters on the escaped email in this pool and marks CONFIRMED users as native", async () => {
    const { client, adapter } = adapterWith(async () => ({
      Users: [
        { Username: "uuid-1", UserStatus: "CONFIRMED" },
        { Username: "Google_123", UserStatus: "EXTERNAL_PROVIDER" },
        { Username: "uuid-3", UserStatus: "UNCONFIRMED" },
        { UserStatus: "CONFIRMED" },
      ],
    }));

    const users = await adapter.findUsersByEmail('evil" or email = "x@example.com');
    expect(users).toEqual([
      { username: "uuid-1", native: true },
      { username: "Google_123", native: false },
      { username: "uuid-3", native: false },
    ]);

    const command = client.send.mock.calls[0][0] as ListUsersCommand;
    expect(command).toBeInstanceOf(ListUsersCommand);
    expect(command.input.UserPoolId).toBe("us-west-2_POOL");
    expect(command.input.Filter).toBe('email = "evil\\" or email = \\"x@example.com"');
  });

  it("returns an empty list when nobody matches", async () => {
    const { adapter } = adapterWith(async () => ({}));
    expect(await adapter.findUsersByEmail("nobody@example.com")).toEqual([]);
  });
});

describe("setPassword / signOutEverywhere", () => {
  it("sets a permanent password for the user in this pool", async () => {
    const { client, adapter } = adapterWith(async () => ({}));
    await adapter.setPassword("uuid-1", "Str0ng!pass");
    const command = client.send.mock.calls[0][0] as AdminSetUserPasswordCommand;
    expect(command).toBeInstanceOf(AdminSetUserPasswordCommand);
    expect(command.input).toEqual({
      UserPoolId: "us-west-2_POOL",
      Username: "uuid-1",
      Password: "Str0ng!pass",
      Permanent: true,
    });
  });

  it("maps InvalidPasswordException to PasswordPolicyError and rethrows anything else", async () => {
    const policy = adapterWith(async () => {
      throw Object.assign(new Error("Password did not conform with policy"), { name: "InvalidPasswordException" });
    });
    await expect(policy.adapter.setPassword("u", "weak")).rejects.toBeInstanceOf(PasswordPolicyError);

    const other = adapterWith(async () => {
      throw Object.assign(new Error("boom"), { name: "InternalErrorException" });
    });
    await expect(other.adapter.setPassword("u", "pw")).rejects.toThrow("boom");
  });

  it("revokes all sessions with a global sign out", async () => {
    const { client, adapter } = adapterWith(async () => ({}));
    await adapter.signOutEverywhere("uuid-1");
    const command = client.send.mock.calls[0][0] as AdminUserGlobalSignOutCommand;
    expect(command).toBeInstanceOf(AdminUserGlobalSignOutCommand);
    expect(command.input).toEqual({ UserPoolId: "us-west-2_POOL", Username: "uuid-1" });
  });
});

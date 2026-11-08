import { neonConfig } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";
import { createPool } from "./connect";

// Pools connect lazily, so these only check how the driver is configured.
describe("createPool", () => {
  it("drops TLS for localhost only", async () => {
    const local = createPool("postgres://postgres:postgres@localhost:5432/monmon");
    expect(neonConfig.useSecureWebSocket).toBe(false);
    await local.end();
  });

  it("uses a secure websocket for any other host, even after a local pool", async () => {
    const local = createPool("postgres://postgres:postgres@127.0.0.1:5432/monmon");
    const remote = createPool("postgresql://user:pass@ep-quiet-123.us-west-2.aws.neon.tech/monmon?sslmode=require");
    expect(neonConfig.useSecureWebSocket).toBe(true);
    expect(neonConfig.pipelineTLS).toBe(false);
    expect(neonConfig.pipelineConnect).toBe("password");
    const proxy = neonConfig.wsProxy;
    expect(typeof proxy === "function" ? proxy("ep-quiet-123.neon.tech", 5432) : proxy).toBe(
      "ep-quiet-123.neon.tech/v2",
    );
    await Promise.all([local.end(), remote.end()]);
  });
});

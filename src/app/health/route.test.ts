import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("@/lib/db", () => ({ getDb: () => db }));
vi.mock("@/lib/monitoring", () => ({ reportError: vi.fn() }));

beforeEach(() => {
  vi.resetModules();
  db.execute.mockReset();
});

async function load() {
  return import("./route");
}

describe("/health", () => {
  it("answers 200 {ok:true} with no-store and nothing else when the database answers", async () => {
    db.execute.mockResolvedValue({ rows: [{ "?column?": 1 }] });
    const { GET } = await load();
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect([...response.headers.keys()].sort()).toEqual(["cache-control", "content-type"]);
  });

  it("answers 503 {ok:false} without any error detail when the database fails", async () => {
    db.execute.mockRejectedValue(new Error("password authentication failed for user postgres"));
    const { GET } = await load();
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('{"ok":false}');
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("answers HEAD with the same status and no body", async () => {
    db.execute.mockResolvedValue({});
    const { HEAD } = await load();
    const response = await HEAD();
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("asks the database once for several requests", async () => {
    db.execute.mockResolvedValue({});
    const { GET, HEAD } = await load();
    await Promise.all([GET(), GET(), HEAD()]);
    expect(db.execute).toHaveBeenCalledTimes(1);
  });
});

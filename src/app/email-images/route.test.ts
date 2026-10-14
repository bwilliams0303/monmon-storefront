import { beforeEach, describe, expect, it, vi } from "vitest";

const loadEmailJpeg = vi.fn();
vi.mock("@/lib/images/email-jpeg", () => ({
  loadEmailJpeg: (...args: unknown[]) => loadEmailJpeg(...args),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({ marker: "db" }) }));

import { GET } from "./[file]/route";

const call = (file: string) =>
  GET(new Request(`http://localhost:3000/email-images/${file}`), {
    params: Promise.resolve({ file }),
  } as never);

beforeEach(() => loadEmailJpeg.mockReset());

describe("GET /email-images/[file]", () => {
  it("sends the JPEG with long immutable cache headers", async () => {
    loadEmailJpeg.mockResolvedValue({ status: 200, body: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });

    const response = await call("5.jpg");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
    expect(loadEmailJpeg).toHaveBeenCalledWith({ marker: "db" }, "5.jpg");
  });

  it("answers 404 and 502 without caching them", async () => {
    loadEmailJpeg.mockResolvedValueOnce({ status: 404 });
    const missing = await call("999.jpg");
    expect(missing.status).toBe(404);
    expect(missing.headers.get("cache-control")).toBe("no-store");

    loadEmailJpeg.mockResolvedValueOnce({ status: 502 });
    const broken = await call("5.jpg");
    expect(broken.status).toBe(502);
    expect(broken.headers.get("cache-control")).toBe("no-store");
  });
});

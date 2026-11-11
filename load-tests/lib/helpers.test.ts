import { describe, expect, it } from "vitest";
import {
  checkTarget,
  classifyPaths,
  classifyStatus,
  extractAssets,
  isSafePath,
  pathsFromHtml,
  pathsFromSitemap,
  pick,
  profileStages,
  profileThresholds,
  summaryText,
  thinkTimeSeconds,
  timestampForFile,
} from "./helpers.js";

describe("checkTarget", () => {
  it.each([
    "https://staging.wearmonmon.com",
    "https://staging.wearmonmon.com/",
    "http://localhost:3100",
    "http://127.0.0.1:3100",
    "http://shop.localhost:3100",
  ])("allows %s", (url) => {
    expect(checkTarget(url).ok).toBe(true);
  });

  it("returns the origin without a path", () => {
    expect(checkTarget("https://staging.wearmonmon.com/cart?x=1")).toMatchObject({
      ok: true,
      baseUrl: "https://staging.wearmonmon.com",
    });
  });

  it.each([
    "https://wearmonmon.com",
    "https://www.wearmonmon.com",
    "https://WEARMONMON.com",
    "https://wearmonmon.com.",
    "https://staging.wearmonmon.com.evil.test",
    "https://evil-staging.wearmonmon.com",
    "https://staging.wearmonmon.com@evil.test",
    "https://evil.test/staging.wearmonmon.com",
    "https://localhost.evil.test",
    "https://notlocalhost",
    "http://staging.wearmonmon.com",
    "ftp://localhost",
    "not a url",
    "",
    undefined,
  ])("refuses %s", (url) => {
    expect(checkTarget(url).ok).toBe(false);
  });

  it("says production is production", () => {
    expect(checkTarget("https://wearmonmon.com").error).toContain("PRODUCTION");
    expect(checkTarget("https://www.wearmonmon.com").error).toContain("PRODUCTION");
  });
});

describe("isSafePath", () => {
  it.each([
    "/admin",
    "/admin/orders",
    "/api/webhooks/stripe",
    "/pulse",
    "/checkout/success",
    "/auth/login",
    "/account",
    "/contact",
    "/orders/abc",
  ])("blocks %s", (path) => expect(isSafePath(path)).toBe(false));

  it.each(["/", "/cart", "/collections/women", "/products/classic-tee", "/policies/shipping", "/pulsefoo"])(
    "allows %s",
    (path) => expect(isSafePath(path)).toBe(true),
  );
});

describe("path discovery", () => {
  it("reads sitemap paths whatever the host in the sitemap says", () => {
    const xml = `<urlset><url><loc>http://localhost:3000/products/a</loc></url><url><loc>https://x.test/collections/b?z=1&amp;y=2</loc></url></urlset>`;
    expect(pathsFromSitemap(xml)).toEqual(["/products/a", "/collections/b"]);
  });

  it("reads same-site links from HTML and drops query strings", () => {
    const html = `<a class="x" href="/collections/all?print=blossom">a</a><a href="//evil.test/x">b</a><a href="https://other.test/">c</a><a href="/about#top">d</a>`;
    expect(pathsFromHtml(html)).toEqual(["/collections/all", "/about"]);
  });

  it("sorts paths into page types and drops forbidden and duplicate ones", () => {
    const found = classifyPaths([
      "/collections/women",
      "/collections/women",
      "/collections/all",
      "/products/classic-tee",
      "/products/classic-tee/extra",
      "/policies/shipping",
      "/admin/products",
      "/auth/login",
      "/about",
    ]);
    expect(found).toEqual({
      collections: ["/collections/women", "/collections/all"],
      products: ["/products/classic-tee"],
      policies: ["/policies/shipping"],
    });
  });
});

describe("extractAssets", () => {
  const html = `
    <link rel="stylesheet" href="/_next/static/chunks/a.css" data-precedence="next"/>
    <link rel="icon" href="/icon.png"/>
    <link rel="stylesheet" href="https://fonts.example.test/x.css"/>
    <script src="/_next/static/chunks/a.js" async=""></script>
    <script src="https://tracker.example.test/t.js"></script>
    <img alt="x" src="/seed/black-800.webp" srcSet="a 400w"/>
    <img src="https://d123.cloudfront.net/p/1-800.webp"/>
    <img src="https://tracker.example.test/pixel.gif"/>
    <img src="/seed/black-800.webp"/>`;
  const files = extractAssets(html, "https://staging.wearmonmon.com/products/a");

  it("takes same-origin css and js, and images from the site or the images CDN", () => {
    expect(files.map((f) => f.url)).toEqual([
      "https://staging.wearmonmon.com/_next/static/chunks/a.css",
      "https://staging.wearmonmon.com/_next/static/chunks/a.js",
      "https://staging.wearmonmon.com/seed/black-800.webp",
      "https://d123.cloudfront.net/p/1-800.webp",
    ]);
  });

  it("marks only the site's own files as same origin (the password goes only to those)", () => {
    expect(files.map((f) => f.sameOrigin)).toEqual([true, true, true, false]);
  });

  it("caps images", () => {
    const many = Array.from({ length: 20 }, (_, i) => `<img src="/i${i}.webp"/>`).join("");
    expect(extractAssets(many, "http://localhost:3100/", 4)).toHaveLength(4);
  });
});

describe("small helpers", () => {
  it("think time is 2 to 5 seconds", () => {
    expect(thinkTimeSeconds(0)).toBe(2);
    expect(thinkTimeSeconds(1)).toBe(5);
  });

  it("pick stays in range", () => {
    expect(pick(["a", "b", "c"], 0)).toBe("a");
    expect(pick(["a", "b", "c"], 0.999999)).toBe("c");
    expect(pick(["a", "b", "c"], 1)).toBe("c");
  });

  it("classifies statuses", () => {
    expect(classifyStatus(0)).toBe("timeout");
    expect(classifyStatus(401)).toBe("auth");
    expect(classifyStatus(403)).toBe("auth");
    expect(classifyStatus(429)).toBe("throttle");
    expect(classifyStatus(503)).toBe("throttle");
    expect(classifyStatus(500)).toBe("server_error");
    expect(classifyStatus(502)).toBe("server_error");
    expect(classifyStatus(404)).toBe("ok");
    expect(classifyStatus(200)).toBe("ok");
  });

  it("formats file timestamps without colons", () => {
    expect(timestampForFile(new Date("2026-11-10T14:30:00.123Z"))).toBe("2026-11-10T14-30-00Z");
  });
});

describe("profiles", () => {
  it("smoke is 3 users for a minute", () => {
    expect(profileStages("smoke")).toEqual([{ duration: "1m", target: 3 }]);
  });

  it("launch reaches 100, then 300, and ends at 0", () => {
    const stages = profileStages("launch")!;
    expect(Math.max(...stages.map((s) => s.target))).toBe(300);
    expect(stages[0]).toEqual({ duration: "2m", target: 100 });
    expect(stages[1]).toEqual({ duration: "10m", target: 100 });
    expect(stages.at(-1)!.target).toBe(0);
  });

  it("viral steps through 100, 250, 500, 750 and 1000 users, then ramps down", () => {
    const stages = profileStages("viral")!;
    const holds = stages.filter((s) => s.duration === "2m" && s.target > 0).map((s) => s.target);
    expect(holds).toEqual([100, 250, 500, 750, 1000]);
    expect(stages.at(-1)!.target).toBe(0);
  });

  it("rejects unknown profiles", () => {
    expect(profileStages("nope")).toBeNull();
  });

  it("launch fails on p95 page time over 1.5 s, assets excluded", () => {
    const t = profileThresholds("launch");
    expect(t["http_req_duration{kind:page}"]).toEqual(["p(95)<1500"]);
    expect(t.http_req_failed).toEqual(["rate<0.01"]);
  });

  it("viral aborts only above 25% failures, after a delay", () => {
    const rules = profileThresholds("viral").http_req_failed;
    expect(rules).toContainEqual({ threshold: "rate<0.25", abortOnFail: true, delayAbortEval: "30s" });
    expect(profileThresholds("launch").http_req_failed).not.toContainEqual(
      expect.objectContaining({ abortOnFail: true }),
    );
  });

  it("every profile reports each page type", () => {
    for (const name of ["smoke", "launch", "viral"]) {
      const t: Record<string, unknown> = profileThresholds(name);
      for (const kind of ["home", "collection", "product", "cart", "policy"]) {
        expect(t[`http_req_duration{page:${kind}}`]).toBeDefined();
      }
    }
  });
});

describe("summaryText", () => {
  it("reports counts, page times and failed thresholds", () => {
    const text = summaryText(
      {
        metrics: {
          http_reqs: { values: { count: 120 } },
          iterations: { values: { count: 20 } },
          http_req_failed: { values: { rate: 0.05 }, thresholds: { "rate<0.01": { ok: false } } },
          vus_max: { values: { max: 3 } },
          mm_server_errors: { values: { count: 4 } },
          "http_req_duration{page:home}": { values: { med: 100, "p(95)": 250, max: 400 } },
          "http_req_duration{kind:page}": { values: { med: 120, "p(95)": 300, max: 500 } },
        },
      },
      "smoke",
      "http://localhost:3100",
    );
    expect(text).toContain('profile "smoke" against http://localhost:3100');
    expect(text).toContain("5xx server errors:   4");
    expect(text).toContain("5.00%");
    expect(text).toContain("home");
    expect(text).toContain("Thresholds FAILED");
    expect(text).toContain("http_req_failed: rate<0.01");
  });

  it("says the test did not run when setup failed, instead of reporting a pass", () => {
    const text = summaryText({ metrics: { http_reqs: { values: { count: 3 } } } }, "launch", "https://staging.wearmonmon.com");
    expect(text).toContain("THE TEST DID NOT RUN");
    expect(text).not.toContain("all passed");
    expect(summaryText({}, "smoke", "http://localhost:3100")).toContain("THE TEST DID NOT RUN");
  });
});

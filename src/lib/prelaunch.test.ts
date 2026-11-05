import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PRELAUNCH_POLICY_PATHS } from "./prelaunch";

describe("PRELAUNCH_POLICY_PATHS", () => {
  const dir = join(process.cwd(), "src/app/policies");
  const pages = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, "page.tsx")))
    .map((entry) => `/policies/${entry.name}`);

  it("lists exactly the policy pages that exist, so none is blocked or forgotten", () => {
    expect([...PRELAUNCH_POLICY_PATHS].sort()).toEqual(pages.sort());
  });
});

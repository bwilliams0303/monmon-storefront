import { describe, expect, it } from "vitest";
import { IDLE, fail, formStrings, ok } from "./action-state";
import * as catalogParse from "@/lib/admin/catalog/parse";

describe("action state helpers", () => {
  it("starts idle with an empty message", () => {
    expect(IDLE).toEqual({ status: "idle", message: "" });
  });

  it("builds success and error states", () => {
    expect(ok("Saved.")).toEqual({ status: "success", message: "Saved." });
    expect(fail("Nope.")).toEqual({ status: "error", message: "Nope.", fieldErrors: undefined });
    expect(fail("Fix it.", { name: "Enter a name." })).toEqual({
      status: "error",
      message: "Fix it.",
      fieldErrors: { name: "Enter a name." },
    });
  });

  it("keeps string fields, last value wins, and skips files", () => {
    const data = new FormData();
    data.append("a", "1");
    data.append("a", "2");
    data.append("b", "x");
    data.append("file", new File(["hi"], "hi.txt"));
    expect(formStrings(data)).toEqual({ a: "2", b: "x" });
  });

  it("is the same helper set the admin catalog re-exports", () => {
    expect(catalogParse.IDLE).toBe(IDLE);
    expect(catalogParse.ok).toBe(ok);
    expect(catalogParse.fail).toBe(fail);
    expect(catalogParse.formStrings).toBe(formStrings);
  });
});

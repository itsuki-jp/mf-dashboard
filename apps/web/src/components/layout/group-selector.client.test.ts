import { describe, expect, it } from "vitest";
import { buildGroupSelectionPath } from "./group-selector.client";

describe("buildGroupSelectionPath", () => {
  it("グループ切替時に収支ページのクエリとハッシュを保つ", () => {
    expect(
      buildGroupSelectionPath("/group-a/cf/2026-07", "group-b", "?tab=transactions", "#breakdown"),
    ).toBe("/group-b/cf/2026-07?tab=transactions#breakdown");
  });

  it("queryがない既存のpathname-only呼び出しを保つ", () => {
    expect(buildGroupSelectionPath("/group-a/cf/2026-07", "group-b")).toBe("/group-b/cf/2026-07");
  });
});

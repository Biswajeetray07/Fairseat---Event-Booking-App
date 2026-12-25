import { describe, expect, it } from "vitest";
import { pathOf, returnPath } from "./auth.navigation";

describe("where to go after signing in", () => {
  it("is the page the visitor came from, with its search and hash", () => {
    const from = pathOf({
      pathname: "/events/1",
      search: "?offer=waiting",
      hash: "#map",
      state: null,
      key: "default",
    });
    expect(returnPath({ from })).toBe("/events/1?offer=waiting#map");
  });

  it("is never another site", () => {
    for (const from of ["https://evil.example", "//evil.example", "javascript:alert(1)", 5]) {
      expect(returnPath({ from }), String(from)).toBe("/events");
    }
    expect(returnPath(null)).toBe("/events");
  });
});

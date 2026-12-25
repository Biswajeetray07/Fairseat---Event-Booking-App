import { describe, expect, it } from "vitest";
import { waitTime } from "./wait-time.js";

describe("waitTime", () => {
  it.each([
    [0, "1 second"],
    [1_000, "1 second"],
    [40_200, "41 seconds"],
    [60_000, "1 minute"],
    [61_000, "2 minutes"],
    [15 * 60_000, "15 minutes"],
  ])("describes %i ms as %s", (ms, text) => {
    expect(waitTime(ms)).toBe(text);
  });
});

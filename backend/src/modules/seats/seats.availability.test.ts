import { describe, expect, it } from "vitest";
import { currentSeatStatus } from "./seats.availability.js";

const now = new Date("2027-01-01T12:00:00Z");
const earlier = new Date("2027-01-01T11:59:59Z");
const later = new Date("2027-01-01T12:00:01Z");

describe("currentSeatStatus", () => {
  it.each([
    ["AVAILABLE", null, "AVAILABLE"],
    ["HELD", later, "HELD"],
    ["HELD", now, "AVAILABLE"],
    ["HELD", earlier, "AVAILABLE"],
    ["SOLD", null, "SOLD"],
  ] as const)("%s until %s is %s", (status, holdExpiresAt, expected) => {
    expect(currentSeatStatus({ status, holdExpiresAt }, now)).toBe(expected);
  });
});

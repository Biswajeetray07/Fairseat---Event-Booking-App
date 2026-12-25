import { describe, expect, it } from "vitest";
import {
  fromLocalInput,
  isKnownTimeZone,
  offsetAt,
  timeZoneNames,
  toLocalInput,
} from "./time-zone";

const HOUR_MS = 60 * 60 * 1000;

describe("offsetAt", () => {
  it("knows zones with half hours, and the change to summer time", () => {
    const winter = Date.parse("2027-01-15T12:00:00Z");
    const summer = Date.parse("2027-07-15T12:00:00.250Z");
    expect(offsetAt(winter, "Asia/Kolkata")).toBe(5.5 * HOUR_MS);
    expect(offsetAt(winter, "America/New_York")).toBe(-5 * HOUR_MS);
    expect(offsetAt(summer, "America/New_York")).toBe(-4 * HOUR_MS);
  });
});

describe("the value of a date and time input", () => {
  it("shows the clock at the venue", () => {
    expect(toLocalInput("2027-03-14T13:30:00.000Z", "Asia/Kolkata")).toBe("2027-03-14T19:00");
    // Already the next day there
    expect(toLocalInput("2027-03-14T13:30:00.000Z", "Pacific/Auckland")).toBe("2027-03-15T02:30");
  });

  it("turns back into the same moment, also around a clock change", () => {
    // Clocks in New York go forward on 14 March 2027 at 2:00 and back on 7 November at 2:00
    const moments = [
      "2027-03-14T06:30:00.000Z",
      "2027-03-14T07:30:00.000Z",
      "2027-11-07T04:30:00.000Z",
      "2027-11-07T07:30:00.000Z",
    ];
    for (const moment of moments) {
      const text = toLocalInput(moment, "America/New_York");
      expect(new Date(fromLocalInput(text, "America/New_York")).toISOString()).toBe(moment);
    }
  });

  it("is not a number for an empty or broken input", () => {
    expect(fromLocalInput("", "Asia/Kolkata")).toBeNaN();
    expect(fromLocalInput("2027-13-45T99:00", "Asia/Kolkata")).toBeNaN();
  });
});

describe("the list of time zones", () => {
  it("has the new names, and always the selected zone", () => {
    const names = timeZoneNames("Mars/Olympus");
    expect(names).toContain("Asia/Kolkata");
    expect(names).not.toContain("Asia/Calcutta");
    expect(names).toContain("Mars/Olympus");
    expect(new Set(names).size).toBe(names.length);
  });

  it("can tell which names this browser knows", () => {
    expect(isKnownTimeZone("Asia/Kolkata")).toBe(true);
    expect(isKnownTimeZone("Mars/Olympus")).toBe(false);
  });
});

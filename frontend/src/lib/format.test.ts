import { describe, expect, it } from "vitest";
import {
  formatCountdown,
  formatDateTime,
  formatDayAndMonth,
  formatList,
  formatMoney,
} from "./format";

/** Browsers put different kinds of spaces between a time and "pm". */
const withPlainSpaces = (text: string) => text.replace(/\s/g, " ");

describe("formatDateTime", () => {
  const evening = "2027-03-14T13:30:00.000Z";

  it("leaves out the zone if the visitor's clock shows the same time", () => {
    const text = withPlainSpaces(formatDateTime(evening, "Asia/Kolkata"));
    expect(text).toContain("14 Mar");
    expect(text).toMatch(/7:00 pm$/i);
    // Another zone, but the clocks there are the same
    expect(formatDateTime(evening, "Asia/Colombo")).toBe(formatDateTime(evening, "Asia/Kolkata"));
  });

  it("shows the time at the venue with its zone to visitors from elsewhere", () => {
    expect(withPlainSpaces(formatDateTime(evening, "Europe/London"))).toMatch(
      /1:30 pm \((GMT|UTC).*\)$/i,
    );
  });

  it("falls back to the visitor's own time, and says so, if the browser lacks the zone", () => {
    expect(withPlainSpaces(formatDateTime(evening, "Mars/Olympus"))).toMatch(/7:00 pm \(.+\)$/i);
  });
});

describe("formatDayAndMonth", () => {
  it("uses the day at the venue", () => {
    const lateEvening = "2027-03-31T20:00:00.000Z";
    expect(formatDayAndMonth(lateEvening, "Europe/London")).toEqual({ day: "31", month: "Mar" });
    expect(formatDayAndMonth(lateEvening, "Asia/Kolkata")).toEqual({ day: "1", month: "Apr" });
  });
});

describe("the other formats", () => {
  it("shows paise only if there are any", () => {
    expect(formatMoney(150_000, "INR")).toBe("₹1,500");
    expect(formatMoney(150_050, "INR")).toBe("₹1,500.50");
  });

  it("never lets a countdown go below zero, and rounds up", () => {
    expect(formatCountdown(545_000)).toBe("9:05");
    expect(formatCountdown(100)).toBe("0:01");
    expect(formatCountdown(-5_000)).toBe("0:00");
  });

  it("joins a list like a sentence", () => {
    expect(formatList(["C7"])).toBe("C7");
    expect(formatList(["C7", "C8"])).toBe("C7 and C8");
  });
});

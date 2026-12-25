import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DEVICE_TIME = Date.parse("2027-03-14T12:00:00Z");
const MINUTE_MS = 60_000;

describe("the server's clock", () => {
  let clock: typeof import("./clock");

  beforeEach(async () => {
    vi.useFakeTimers({ now: DEVICE_TIME });
    // The clock remembers what it has learned, so every test starts with a new one
    vi.resetModules();
    clock = await import("./clock");
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is the device's clock until the first answer", () => {
    expect(clock.serverNow()).toBe(DEVICE_TIME);
  });

  it("corrects a device that is five minutes slow", () => {
    const sentAt = DEVICE_TIME - 100;
    clock.learnServerTime(DEVICE_TIME + 5 * MINUTE_MS, sentAt, DEVICE_TIME);
    expect(clock.serverNow()).toBe(DEVICE_TIME + 5 * MINUTE_MS);
  });

  it("does not let a slow answer spoil what a fast one has shown", () => {
    clock.learnServerTime(DEVICE_TIME, DEVICE_TIME - 50, DEVICE_TIME);
    // Took 20 seconds, and the server read its clock somewhere in between
    clock.learnServerTime(DEVICE_TIME + 1_000, DEVICE_TIME, DEVICE_TIME + 20_000);
    expect(clock.serverNow()).toBe(DEVICE_TIME);
  });

  it("follows a device whose clock is changed while the page is open", () => {
    clock.learnServerTime(DEVICE_TIME, DEVICE_TIME - 50, DEVICE_TIME);
    const changed = DEVICE_TIME + 60 * MINUTE_MS;
    vi.setSystemTime(changed);
    clock.learnServerTime(DEVICE_TIME, changed - 50, changed);
    expect(Math.abs(clock.serverNow() - DEVICE_TIME)).toBeLessThanOrEqual(50);
  });
});

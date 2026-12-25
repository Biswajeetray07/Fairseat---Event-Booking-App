import { describe, expect, it } from "vitest";
import { deviceName, isMobile } from "./device-name.js";

const CHROME = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K)";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15";

describe("deviceName", () => {
  it.each([
    [`${WINDOWS} ${CHROME} Safari/537.36`, "Chrome on Windows"],
    [`${WINDOWS} ${CHROME} Safari/537.36 Edg/140.0.0.0`, "Edge on Windows"],
    [`${WINDOWS} ${CHROME} Safari/537.36 OPR/120.0.0.0`, "Opera on Windows"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0", "Firefox on Linux"],
    [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
      "Safari on Mac",
    ],
    [`${ANDROID} ${CHROME} Mobile Safari/537.36`, "Chrome on Android"],
    [
      `${ANDROID} AppleWebKit/537.36 SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`,
      "Samsung Internet on Android",
    ],
    [`${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`, "Safari on iPhone"],
    [`${IPHONE} CriOS/140.0.0.0 Mobile/15E148 Safari/604.1`, "Chrome on iPhone"],
    ["curl/8.9.1", "Unknown device"],
    [null, "Unknown device"],
  ])("reads %s", (userAgent, name) => {
    expect(deviceName(userAgent)).toBe(name);
  });
});

describe("isMobile", () => {
  it("tells phones and tablets from computers", () => {
    expect(isMobile(`${ANDROID} ${CHROME} Mobile Safari/537.36`)).toBe(true);
    expect(isMobile(IPHONE)).toBe(true);
    expect(isMobile(`${WINDOWS} ${CHROME} Safari/537.36`)).toBe(false);
    expect(isMobile(null)).toBe(false);
  });
});

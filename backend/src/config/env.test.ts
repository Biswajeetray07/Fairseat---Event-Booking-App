import { describe, expect, it } from "vitest";
import { testEnv } from "../test/test-env.js";
import { parseEnv } from "./env.js";

/** Settings that a public server could really have. */
const ONLINE = {
  ...testEnv,
  NODE_ENV: "production",
  CORS_ORIGIN: "https://fairseat.example",
  TRUST_PROXY: "1",
  RATE_LIMIT_ENABLED: "true",
  PAYMENT_PROVIDER: "stripe",
  STRIPE_SECRET_KEY: "sk_test_made_up",
  STRIPE_WEBHOOK_SECRET: "whsec_made_up",
  MAIL_HOST: "smtp.fairseat.example",
  POSTERS_ENABLED: "false",
};

describe("the settings of a production server", () => {
  it("are accepted when they are safe", () => {
    expect(parseEnv(ONLINE).NODE_ENV).toBe("production");
    expect(parseEnv({ ...ONLINE, TRUST_PROXY: "0" }).TRUST_PROXY).toBe(0);
  });

  it.each([
    ["CORS_ORIGIN", undefined],
    ["CORS_ORIGIN", "http://fairseat.example"],
    ["CORS_ORIGIN", "https://localhost"],
    ["CORS_ORIGIN", "https://fairseat.example/"],
    ["CORS_ORIGIN", "fairseat"],
    ["TRUST_PROXY", undefined],
    ["RATE_LIMIT_ENABLED", "false"],
    ["PAYMENT_PROVIDER", "fake-pay"],
    ["MAIL_HOST", undefined],
    ["POSTERS_ENABLED", "true"],
  ])("stop the server from starting with %s=%s", (setting, value) => {
    const settings = { ...ONLINE, [setting]: value };

    expect(() => parseEnv(settings)).toThrow("Invalid environment variables");
    // The same settings are fine on a laptop, and for a load test that asks for them
    expect(() => parseEnv({ ...settings, NODE_ENV: "development" })).not.toThrow();
    expect(() => parseEnv({ ...settings, ALLOW_UNSAFE_SETTINGS: "true" })).not.toThrow();
  });

  it("are all checked at once, so nobody has to fix them one by one", () => {
    const settings = { ...ONLINE, CORS_ORIGIN: undefined, TRUST_PROXY: undefined };

    expect(() => parseEnv(settings)).toThrow(/CORS_ORIGIN[^]*TRUST_PROXY/);
  });
});

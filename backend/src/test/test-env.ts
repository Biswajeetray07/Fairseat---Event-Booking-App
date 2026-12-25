import { loadEnvFile } from "../config/load-env-file.js";

loadEnvFile();

/** The same server, but a separate database: "neondb" becomes "neondb_test". */
function testDatabaseUrl(databaseUrl: string | undefined): string {
  if (!databaseUrl) throw new Error("Set DATABASE_URL in .env to run the tests");

  const url = new URL(databaseUrl);
  if (!url.pathname.endsWith("_test")) url.pathname += "_test";
  return url.toString();
}

/** For the migrations, which cannot go through PgBouncer. */
export const directTestDatabaseUrl = testDatabaseUrl(
  process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL,
);

/**
 * Settings for every test run. They take priority over .env, so tests never touch the
 * development database or a real mail server. None of these values are real secrets.
 */
export const testEnv = {
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
  DATABASE_URL: testDatabaseUrl(process.env.DATABASE_URL),
  // Database 1 of the local Redis. Development uses database 0.
  REDIS_URL: "redis://localhost:6379/1",
  JWT_ACCESS_SECRET: "test-only-access-secret-0123456789abcdef",
  JWT_REFRESH_SECRET: "test-only-refresh-secret-0123456789abcdef",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_REFRESH_EXPIRES_IN: "7d",
  OTP_SECRET: "test-only-otp-secret-0123456789abcdef",
  TICKET_SECRET: "test-only-ticket-secret-0123456789abcdef",
  // The tests must not need a built web app
  SERVE_WEB_APP: "false",
  // The poster tests bring their own file storage
  POSTERS_ENABLED: "true",
  // Tests never talk to Stripe, whatever .env says
  PAYMENT_PROVIDER: "fake-pay",
  // The payment tests start their own copy of the fake provider here
  FAKE_PAY_URL: "http://127.0.0.1:4199",
  FAKE_PAY_SECRET: "test-only-fake-pay-secret-0123456789abcdef",
  // Off by default. The rate limit tests switch it on for themselves.
  RATE_LIMIT_ENABLED: "false",
  DEMO_ENABLED: "true",
  DEMO_BUYERS: "130",
  MAIL_HOST: "localhost",
  MAIL_PORT: "1025",
  MAIL_SECURE: "false",
  MAIL_USER: "test-mail-user",
  MAIL_PASS: "test-mail-password",
};

import { z } from "zod";
import { loadEnvFile } from "./load-env-file.js";

const secret = z.string().min(32, "must be at least 32 characters");
const duration = z.string().regex(/^\d+[smhd]$/, "must look like 15m, 12h or 7d");
const flag = z.enum(["true", "false"]).transform((value) => value === "true");

const LOCAL_STORAGE_KEY = "fairseat";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

const settingsSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),

  /** Also serves the built web app from frontend/dist, so both share one address. */
  SERVE_WEB_APP: flag.default(false),

  /** How many proxies sit in front of the API. Production has to say it, also if it is 0. */
  TRUST_PROXY: z.coerce.number().int().min(0).optional(),

  /**
   * Lets production start with settings that no public server may have. Only for load tests,
   * which run the real thing on this computer.
   */
  ALLOW_UNSAFE_SETTINGS: flag.default(false),

  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a Postgres connection URL"),
  DATABASE_POOL_SIZE: z.coerce.number().int().min(1).default(10),

  /**
   * Keeps copies of popular pages, counts requests for the rate limits, and passes live seat
   * changes between API servers. A single server also works without it, or with "off". Several
   * servers need it.
   */
  REDIS_URL: z
    .string()
    .regex(/^(off|rediss?:\/\/.+)$/, 'must be a Redis connection URL or "off"')
    .optional()
    .transform((value) => (value === "off" ? undefined : value)),

  JWT_ACCESS_SECRET: secret,
  JWT_REFRESH_SECRET: secret,
  JWT_ACCESS_EXPIRES_IN: duration.default("15m"),
  JWT_REFRESH_EXPIRES_IN: duration.default("7d"),
  OTP_SECRET: secret,
  /** Signs the QR codes. Changing it makes every ticket's QR code invalid. */
  TICKET_SECRET: secret,

  RATE_LIMIT_ENABLED: flag.default(true),

  /**
   * Whether this server also does the background work, such as emails and refunds. Set it to
   * false if "npm run worker" does it.
   */
  RUN_JOBS: flag.default(true),

  /** The public "Start the rush" page. Every run writes a few thousand rows. */
  DEMO_ENABLED: flag.default(true),
  DEMO_BUYERS: z.coerce.number().int().min(130).max(2000).default(300),

  /** Who takes the payments: our own test server, or Stripe's sandbox. */
  PAYMENT_PROVIDER: z.enum(["fake-pay", "stripe"]).default("fake-pay"),
  STRIPE_SECRET_KEY: z
    .string()
    .startsWith("sk_test_", "must be a sandbox key, because this project never takes real money")
    .optional(),
  /** Shown by "npm run stripe:listen". */
  STRIPE_WEBHOOK_SECRET: z.string().startsWith("whsec_").optional(),

  /** The fake payment provider, started with "npm run pay". */
  FAKE_PAY_URL: z.url().default("http://localhost:4100"),
  /** Both sides use it: we prove who we are, and it signs the messages it sends us. */
  FAKE_PAY_SECRET: secret,

  /** Set to false where there is no file storage. Everything else then still works. */
  POSTERS_ENABLED: flag.default(true),
  /** File storage that speaks Amazon S3's language. Locally: "npm run services:up". */
  STORAGE_ENDPOINT: z.url().default("http://localhost:8333"),
  /** Where browsers upload to, if they need another address than the API. */
  STORAGE_UPLOAD_ENDPOINT: z.url().optional(),
  STORAGE_REGION: z.string().default("us-east-1"),
  STORAGE_BUCKET: z.string().default("fairseat-posters"),
  /** The defaults match docker-compose.yml and are refused in production. */
  STORAGE_ACCESS_KEY: z.string().default(LOCAL_STORAGE_KEY),
  STORAGE_SECRET_KEY: z.string().default("fairseat-local-only"),
  /** Where browsers load files from. Leave unset locally. In production, a CDN. */
  STORAGE_PUBLIC_URL: z.url().optional(),

  MAIL_HOST: z.string().default("localhost"),
  MAIL_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  MAIL_SECURE: flag.default(false),
  MAIL_USER: z.string().optional(),
  MAIL_PASS: z.string().optional(),
  MAIL_FROM: z.string().default("FairSeat <no-reply@fairseat.local>"),
});

type Settings = z.infer<typeof settingsSchema>;

function isPublicOrigin(address: string): boolean {
  const url = URL.parse(address);
  return (
    url !== null &&
    url.protocol === "https:" &&
    // Browsers send it without a path, and compare it letter by letter
    url.origin === address &&
    !LOCAL_HOSTS.has(url.hostname)
  );
}

/**
 * Defaults that help on a laptop and do harm online. Without these checks, the server would start
 * and look fine, but emails would go nowhere or one person could use up everyone's rate limit.
 */
const PRODUCTION_RULES: {
  setting: keyof Settings;
  isSafe: (env: Settings) => boolean;
  message: string;
}[] = [
  {
    setting: "CORS_ORIGIN",
    isSafe: (env) => isPublicOrigin(env.CORS_ORIGIN),
    message: "Must be the web app's public https address, without a slash at the end",
  },
  {
    setting: "TRUST_PROXY",
    isSafe: (env) => env.TRUST_PROXY !== undefined,
    message: "Set how many proxies are in front of the API, or 0. Rate limits depend on it",
  },
  {
    setting: "RATE_LIMIT_ENABLED",
    isSafe: (env) => env.RATE_LIMIT_ENABLED,
    message: "Rate limits cannot be off in production",
  },
  {
    setting: "PAYMENT_PROVIDER",
    isSafe: (env) => env.PAYMENT_PROVIDER === "stripe",
    message: "The fake payment provider is only for development",
  },
  {
    setting: "MAIL_HOST",
    isSafe: (env) => !LOCAL_HOSTS.has(env.MAIL_HOST),
    message: "Set a real mail server, or nobody gets a code to sign up",
  },
  {
    setting: "STORAGE_ACCESS_KEY",
    isSafe: (env) => !env.POSTERS_ENABLED || env.STORAGE_ACCESS_KEY !== LOCAL_STORAGE_KEY,
    message: "Set STORAGE_ACCESS_KEY and STORAGE_SECRET_KEY, or POSTERS_ENABLED=false",
  },
];

const envSchema = settingsSchema
  .refine(
    (env) =>
      new Set([env.JWT_ACCESS_SECRET, env.JWT_REFRESH_SECRET, env.OTP_SECRET, env.TICKET_SECRET])
        .size === 4,
    "JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, OTP_SECRET and TICKET_SECRET must all be different",
  )
  .refine(
    (env) =>
      env.PAYMENT_PROVIDER !== "stripe" || (env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET),
    "PAYMENT_PROVIDER=stripe also needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET",
  )
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== "production" || env.ALLOW_UNSAFE_SETTINGS) return;
    for (const { setting, isSafe, message } of PRODUCTION_RULES) {
      if (!isSafe(env)) ctx.addIssue({ code: "custom", path: [setting], message });
    }
  })
  .transform((env) => {
    const uploadEndpoint = env.STORAGE_UPLOAD_ENDPOINT ?? env.STORAGE_ENDPOINT;
    return {
      ...env,
      STORAGE_UPLOAD_ENDPOINT: uploadEndpoint,
      STORAGE_PUBLIC_URL: env.STORAGE_PUBLIC_URL ?? `${uploadEndpoint}/${env.STORAGE_BUCKET}`,
    };
  });

export type Env = z.infer<typeof envSchema>;

/** Checks every setting, so a mistake stops the server at startup with a clear message. */
export function parseEnv(values: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(values);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

loadEnvFile();

export const env = parseEnv(process.env);

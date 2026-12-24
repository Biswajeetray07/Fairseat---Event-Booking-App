import { execSync } from "node:child_process";
import { testEnv } from "./test-env.js";

/** Creates the test database if it is missing, and applies any new migrations to it. */
export default function setup(): void {
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: testEnv.DATABASE_URL },
  });
}

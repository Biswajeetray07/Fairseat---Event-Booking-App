import { defineConfig } from "vitest/config";
import { testEnv } from "./src/test/test-env.js";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    env: testEnv,
    globalSetup: "./src/test/global-setup.ts",
    // The integration tests share one database, and the cleanup tests delete expired rows
    // everywhere in it, so test files run one at a time.
    fileParallelism: false,
  },
});

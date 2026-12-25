import { defineConfig } from "vitest/config";

// The tests expect a device in India, also when they run on a server in another country
process.env.TZ = "Asia/Kolkata";

// The tests cover the rules and texts that need no browser, so they need none of the plugins
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    unstubGlobals: true,
  },
});

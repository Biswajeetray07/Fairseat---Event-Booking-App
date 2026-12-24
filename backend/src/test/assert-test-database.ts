import { env } from "../config/env.js";

/** Stops an integration test before it deletes rows from anything but a test database. */
export function assertTestDatabaseSafety(): void {
  const databaseName = new URL(env.DATABASE_URL).pathname.slice(1);
  if (env.NODE_ENV !== "test" || !databaseName.endsWith("_test")) {
    throw new Error(`Refusing to run integration tests against the database "${databaseName}"`);
  }
}

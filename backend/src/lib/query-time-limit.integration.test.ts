import { describe, expect, it } from "vitest";
import { QueryTooSlowError, withQueryTimeLimit } from "./query-time-limit.js";

// A real PostgreSQL database. It only sleeps, so no data is needed.

describe("a time limit for queries", { timeout: 30_000 }, () => {
  it("stops a query that runs too long", async () => {
    const startedAt = Date.now();
    const slowQuery = withQueryTimeLimit(200, (tx) => tx.$queryRaw`SELECT pg_sleep(20)::text`);

    await expect(slowQuery).rejects.toBeInstanceOf(QueryTooSlowError);
    expect(Date.now() - startedAt).toBeLessThan(15_000);
  });

  it("returns the answer of a query that is quick enough", async () => {
    const rows = await withQueryTimeLimit(5000, (tx) => tx.$queryRaw`SELECT 1 AS answer`);

    expect(rows).toEqual([{ answer: 1 }]);
  });

  it("passes on other errors unchanged", async () => {
    const failure = withQueryTimeLimit(5000, () => Promise.reject(new Error("Something else")));

    await expect(failure).rejects.toThrow("Something else");
  });
});

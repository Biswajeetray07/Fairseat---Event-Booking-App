import { PrismaPg } from "@prisma/adapter-pg";
import express from "express";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { env } from "../config/env.js";
import { PrismaClient } from "../generated/prisma/client.js";
import { errorMiddleware } from "./error.middleware.js";
import { requestLogger } from "./request-logger.js";

/** Like the real one in lib/prisma.ts, but with a single connection. */
const database = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: env.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 4_000,
  }),
});

const app = express();
app.use(requestLogger);
app.get("/", async (_req, res) => {
  res.json(await database.$queryRaw`SELECT 1 AS answer`);
});
app.use(errorMiddleware);

afterAll(() => database.$disconnect());

describe("errorMiddleware", { timeout: 30_000 }, () => {
  it("says that the server is busy when no database connection becomes free in time", async () => {
    const res = await database.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1`;
        // The transaction keeps the only connection, so this has to wait in vain
        return request(app).get("/");
      },
      { maxWait: 10_000, timeout: 20_000 },
    );

    // The web app asks again by itself after a 503, but not after a 500
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("BUSY");
    expect(res.get("Retry-After")).toBeDefined();
  });
});

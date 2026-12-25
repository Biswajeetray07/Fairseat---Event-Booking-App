import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";
import app from "../../app.js";
import { prisma } from "../../lib/prisma.js";

afterAll(() => prisma.$disconnect());

describe("GET /healthz", () => {
  it("returns 200 when the database is up", async () => {
    const res = await request(app).get("/healthz");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", database: "up" });
  });

  it("returns 200 when every database connection is in use for a while", async () => {
    let finish = (): void => {};
    const slow = new Promise<void>((resolve) => (finish = resolve));
    vi.spyOn(prisma, "$queryRaw").mockReturnValueOnce(slow as never);

    const res = await request(app).get("/healthz");
    finish();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", database: "busy" });
  });

  it("returns 503 when the database is down", async () => {
    vi.spyOn(prisma, "$queryRaw").mockRejectedValueOnce(new Error("connection refused"));

    const res = await request(app).get("/healthz");

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "degraded", database: "down" });
  });
});

describe("GET /metrics", () => {
  it("reports how long requests took", async () => {
    await request(app).get("/healthz");

    const res = await request(app).get("/metrics");

    expect(res.status).toBe(200);
    expect(res.text).toContain("http_request_duration_seconds");
  });
});

describe("error responses", () => {
  it("answers an unknown address with 404 in the standard shape", async () => {
    const res = await request(app).get("/no-such-page");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: { message: "Nothing was found at this address", statusCode: 404 },
    });
  });

  it("answers broken JSON with 400 in the standard shape", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send("{ not json");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      success: false,
      error: { message: "The request could not be read", statusCode: 400 },
    });
  });
});

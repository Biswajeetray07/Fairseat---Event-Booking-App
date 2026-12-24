import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serveWebApp } from "./web-app.js";

const PAGE = "<!doctype html><title>FairSeat</title>";

let folder: string;
let app: express.Express;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "fairseat-web-app-"));
  await mkdir(join(folder, "assets"));
  await writeFile(join(folder, "index.html"), PAGE);
  await writeFile(join(folder, "favicon.svg"), "<svg></svg>");
  await writeFile(join(folder, "assets", "index-abc123.js"), "console.log('hi');");

  app = express();
  app.get("/api/events", (_req, res) => void res.json({ success: true }));
  app.use(serveWebApp(folder));
  app.use((_req, res) => void res.status(404).json({ success: false }));
});

afterAll(() => rm(folder, { recursive: true, force: true }));

describe("serving the web app", () => {
  it.each(["/", "/events/123", "/bookings/123?from=checkout"])(
    "answers %s with the page, which is never kept",
    async (path) => {
      const res = await request(app).get(path);

      expect(res.status).toBe(200);
      expect(res.text).toBe(PAGE);
      expect(res.headers["cache-control"]).toBe("no-cache");
      expect(res.headers["content-security-policy"]).toBe("frame-ancestors 'none'");
    },
  );

  it("lets browsers keep files whose name changes with their content", async () => {
    const res = await request(app).get("/assets/index-abc123.js");

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toContain("immutable");
  });

  it("serves other files as they are", async () => {
    const res = await request(app).get("/favicon.svg");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("image/svg+xml");
  });

  it("leaves the API alone, also when an address does not exist there", async () => {
    expect((await request(app).get("/api/events")).body).toEqual({ success: true });
    expect((await request(app).get("/api/nothing")).status).toBe(404);
    expect((await request(app).post("/events/123")).status).toBe(404);
  });

  it("does not answer a missing file with the page", async () => {
    expect((await request(app).get("/assets/index-old.js")).status).toBe(404);
  });

  it("refuses to start without a built web app", () => {
    expect(() => serveWebApp(join(folder, "missing"))).toThrow("npm run build");
  });
});

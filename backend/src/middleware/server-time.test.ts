import cors from "cors";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { corsOptions } from "../config/cors.js";
import { serverTime } from "./server-time.js";

const app = express();
app.use(cors(corsOptions));
app.use(serverTime);
app.get("/", (_req, res) => void res.json({ success: true }));
app.get("/refused", (_req, res) => void res.status(403).json({ success: false }));

describe("the server's time", () => {
  it("comes with every answer, also with a refusal", async () => {
    for (const path of ["/", "/refused"]) {
      const before = Date.now();
      const res = await request(app).get(path);

      const time = Number(res.headers["x-server-time"]);
      expect(time).toBeGreaterThanOrEqual(before);
      expect(time).toBeLessThanOrEqual(Date.now());
    }
  });

  it("can be read by the web app when it runs at another address", async () => {
    const res = await request(app).get("/");

    expect(res.headers["access-control-expose-headers"]).toBe("X-Server-Time");
  });
});

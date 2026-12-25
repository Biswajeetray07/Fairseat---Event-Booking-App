import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openEventStream } from "../lib/event-stream.js";
import { errorMiddleware } from "./error.middleware.js";
import { limitOpenStreams } from "./open-stream-limit.js";
import { requestLogger } from "./request-logger.js";

vi.mock("../config/env.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../config/env.js")>();
  return { ...actual, env: { ...actual.env, RATE_LIMIT_ENABLED: true } };
});

let server: Server;
let connections: AbortController[] = [];

/** Opens a stream from a made-up address, and leaves it open. */
async function connect(address: string) {
  const connection = new AbortController();
  connections.push(connection);
  const { port } = server.address() as AddressInfo;
  const { status } = await fetch(`http://127.0.0.1:${port}`, {
    headers: { "X-Forwarded-For": address },
    signal: connection.signal,
  });
  return { status, close: () => connection.abort() };
}

beforeEach(async () => {
  const app = express();
  app.set("trust proxy", 1);
  // The error handler writes to the log of the request
  app.use(requestLogger);
  app.get("/", limitOpenStreams({ perAddress: 2, perServer: 3 }), (_req, res) => {
    openEventStream(res);
  });
  app.use(errorMiddleware);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
});

afterEach(() => {
  for (const connection of connections) connection.abort();
  connections = [];
  server.close();
});

describe("the limit on open streams", () => {
  it("counts for each address, and gives a place back when a stream is closed", async () => {
    const first = await connect("203.0.113.1");
    const second = await connect("203.0.113.1");
    expect([first.status, second.status]).toEqual([200, 200]);

    expect((await connect("203.0.113.1")).status).toBe(429);
    expect((await connect("203.0.113.2")).status).toBe(200);

    first.close();
    await vi.waitFor(async () => expect((await connect("203.0.113.1")).status).toBe(200));
  });

  it("also counts everyone on the server together", async () => {
    const [first] = await Promise.all(["1", "2", "3"].map((last) => connect(`203.0.113.${last}`)));

    expect((await connect("203.0.113.4")).status).toBe(503);

    first.close();
    await vi.waitFor(async () => expect((await connect("203.0.113.4")).status).toBe(200));
  });
});

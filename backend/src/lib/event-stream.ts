import type { Response } from "express";
import { Gauge } from "prom-client";
import { registry } from "./metrics.js";

// Server-sent events: a response that stays open, so the server can keep sending messages.
// The browser reads it with EventSource, which reconnects by itself.

/** Regular traffic, because proxies and browsers close connections that look dead. */
const HEARTBEAT_MS = 20_000;

/** A browser this far behind is disconnected. It reconnects and gets a fresh start. */
const MAX_UNSENT_BYTES = 5 * 1024 * 1024;

const openStreams = new Set<Response>();

new Gauge({
  name: "event_streams_open",
  help: "Browsers that are watching a live seat map",
  registers: [registry],
  collect() {
    this.set(openStreams.size);
  },
});

export interface EventStream {
  send: (event: string, data: unknown) => void;
  /** For data that is already JSON. */
  sendJson: (event: string, json: string) => void;
}

export function openEventStream(res: Response): EventStream {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    // Tells Nginx to pass every message on at once
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();

  const heartbeat = setInterval(() => res.write(": still here\n\n"), HEARTBEAT_MS);
  openStreams.add(res);
  res.on("close", () => {
    clearInterval(heartbeat);
    openStreams.delete(res);
  });

  function sendJson(event: string, json: string): void {
    if (res.writableEnded || res.destroyed) return;
    if (res.writableLength > MAX_UNSENT_BYTES) {
      res.destroy();
      return;
    }
    res.write(`event: ${event}\ndata: ${json}\n\n`);
  }

  return { sendJson, send: (event, data) => sendJson(event, JSON.stringify(data)) };
}

/** Streams never end by themselves, so without this the server could not shut down. */
export function closeEventStreams(): void {
  for (const res of openStreams) res.end();
}

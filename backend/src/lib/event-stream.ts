import type { Response } from "express";
import { Gauge } from "prom-client";
import { registry } from "./metrics.js";

// Server-sent events: a response that stays open, so the server can keep sending messages.
// The browser reads it with EventSource, which reconnects by itself.

/**
 * Regular traffic, because proxies close connections that look dead. The web app listens for it
 * too: when it stops, the connection is broken, even if the browser has not noticed.
 */
const HEARTBEAT_MS = 20_000;

/** A browser this far behind is disconnected. It reconnects and gets a fresh start. */
const MAX_UNSENT_BYTES = 5 * 1024 * 1024;

const openStreams = new Set<Response>();

new Gauge({
  name: "event_streams_open",
  help: "Browsers that are watching a live seat map or a waiting room",
  registers: [registry],
  collect() {
    this.set(openStreams.size);
  },
});

export interface EventStream {
  /** The data is JSON already, because many people get the same message. */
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

  const heartbeat = setInterval(() => res.write("event: heartbeat\ndata: {}\n\n"), HEARTBEAT_MS);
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

  return { sendJson };
}

/** Streams never end by themselves, so without this the server could not shut down. */
export function closeEventStreams(): void {
  for (const res of openStreams) res.end();
}

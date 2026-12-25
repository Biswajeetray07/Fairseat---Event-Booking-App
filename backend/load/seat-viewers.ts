import http from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

// Many people who have a live seat map open. measure-seat-maps.ts starts this as a separate
// process, so its processor time is not counted as the API's.

export interface ViewerSettings {
  baseUrl: string;
  eventId: string;
  viewers: number;
}

export interface Opened {
  failed: number;
  /** How long each person waited for the complete seat map. */
  openMs: number[];
  /** The size of one seat map. */
  snapshotBytes: number;
}

/** Which seat changed, and when one of the viewers heard about it. */
export type Arrival = [seatId: number, receivedAt: number];

export type ViewerMessage =
  { type: "opened"; result: Opened } | { type: "finished"; arrivals: Arrival[] };

/** People arrive before the sale and are already connected when it starts, as in one-seat.js. */
const ARRIVAL_MS = 2_500;
const OPEN_TIMEOUT_MS = 60_000;

const settings = JSON.parse(process.argv[2]) as ViewerSettings;
const eventUrl = `${settings.baseUrl}/api/events/${settings.eventId}`;
const arrivals: Arrival[] = [];

function openEventPage(agent: http.Agent): Promise<void> {
  return new Promise((resolve, reject) => {
    http
      .get(eventUrl, { agent }, (res) => {
        res.resume();
        res.on("end", resolve);
      })
      .on("error", reject);
  });
}

function receive(message: string): void {
  const data = /^event: changes\ndata: (.*)$/s.exec(message)?.[1];
  if (!data) return;
  const receivedAt = Date.now();
  for (const { id } of JSON.parse(data) as { id: number }[]) arrivals.push([id, receivedAt]);
}

/** Resolves with the size of the seat map once all of it has arrived. Then it keeps listening. */
function openSeatMap(agent: http.Agent): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = http.get(`${eventUrl}/seats/stream`, { agent }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`Status ${res.statusCode}`));
        return;
      }
      let unread = "";
      res.setEncoding("utf8").on("data", (text: string) => {
        unread += text;
        for (let end = unread.indexOf("\n\n"); end !== -1; end = unread.indexOf("\n\n")) {
          const message = unread.slice(0, end);
          unread = unread.slice(end + 2);
          if (message.startsWith("event: snapshot")) {
            clearTimeout(timeout);
            resolve(message.length);
          } else {
            receive(message);
          }
        }
      });
      res.on("error", reject);
    });
    request.on("error", reject);
    const timeout = setTimeout(
      () => request.destroy(new Error("The seat map took too long")),
      OPEN_TIMEOUT_MS,
    );
  });
}

function send(message: ViewerMessage): Promise<void> {
  return new Promise((resolve) => process.send?.(message, () => resolve()));
}

process.on("message", () => {
  void send({ type: "finished", arrivals }).then(() => process.exit(0));
});

// Everyone has their own connection and keeps it. Windows refuses most of 1,000 connections that
// are opened at the same moment.
const people = Array.from({ length: settings.viewers }, () => new http.Agent({ keepAlive: true }));
await Promise.all(
  people.map(async (agent) => {
    await sleep(Math.random() * ARRIVAL_MS);
    await openEventPage(agent);
  }),
);
await sleep(500);

const openedAt = performance.now();
const openMs: number[] = [];
let snapshotBytes = 0;
const results = await Promise.allSettled(
  people.map(async (agent) => {
    snapshotBytes = await openSeatMap(agent);
    openMs.push(Math.round(performance.now() - openedAt));
  }),
);

const failures = results.filter((result) => result.status === "rejected");
if (failures.length > 0) console.error("The first failure:", failures[0].reason);
await send({ type: "opened", result: { failed: failures.length, openMs, snapshotBytes } });

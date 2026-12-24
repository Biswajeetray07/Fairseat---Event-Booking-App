import { sleep } from "k6";
import http from "k6/http";
import { Counter, Trend } from "k6/metrics";

// Every buyer asks for the same seat at the same moment. Exactly one of them should get it.
// This runs in k6, not in Node. Run "npm run load:prepare" first.

// Buyers have the event page open before a sale starts, so they are already connected.
// Without this, Windows refuses most of 1,000 connections that are opened at the same moment.
const ARRIVAL_SECONDS = 2.5;
const RUSH_AFTER_MS = 4000;

const BASE_URL = __ENV.BASE_URL || "http://localhost:4000";
const { eventId, seatId, tokens } = JSON.parse(open("./.data/one-seat.json"));

const gotSeat = new Counter("got_seat");
const refused = new Counter("refused");
const failed = new Counter("failed");
const holdTime = new Trend("hold_time", true);

export const options = {
  scenarios: {
    rush: {
      executor: "per-vu-iterations",
      vus: tokens.length,
      iterations: 1,
      maxDuration: "3m",
    },
  },
  thresholds: { got_seat: ["count==1"], failed: ["count==0"] },
};

export function setup() {
  return { rushAt: Date.now() + RUSH_AFTER_MS };
}

export default function ({ rushAt }) {
  sleep(Math.random() * ARRIVAL_SECONDS);
  http.get(`${BASE_URL}/api/events/${eventId}`);
  sleep(Math.max(0, rushAt - Date.now()) / 1000);

  const res = http.post(
    `${BASE_URL}/api/events/${eventId}/holds`,
    JSON.stringify({ seatIds: [seatId] }),
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tokens[__VU - 1]}`,
      },
      timeout: "120s",
    },
  );

  holdTime.add(res.timings.duration);
  if (res.status === 201) gotSeat.add(1);
  else if (res.status === 409) refused.add(1);
  else failed.add(1);
}

export function handleSummary({ metrics }) {
  const count = (name) => (metrics[name] ? metrics[name].values.count : 0);
  const winners = count("got_seat");
  const passed = winners === 1 && count("failed") === 0;
  const slowest = Math.round(metrics.hold_time.values.max);
  const p95 = Math.round(metrics.hold_time.values["p(95)"]);

  return {
    stdout: `
${tokens.length} buyers wanted the same seat

  Got the seat:          ${winners}
  Told it was taken:     ${count("refused")}
  Failed another way:    ${count("failed")}
  95% answered within:   ${p95} ms (slowest: ${slowest} ms)

${passed ? "PASS: one buyer got the seat, everyone else got a clear answer" : `FAIL: the seat went to ${winners} buyers, and ${count("failed")} requests failed`}
`,
    // For compare-locking.ts. The path starts from the folder that k6 was started in.
    "load/.data/one-seat-result.json": JSON.stringify({
      gotSeat: winners,
      refused: count("refused"),
      failed: count("failed"),
      p95Ms: p95,
    }),
  };
}

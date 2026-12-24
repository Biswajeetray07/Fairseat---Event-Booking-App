import http from "k6/http";
import { Counter } from "k6/metrics";

// Every buyer asks for the same seat at the same moment. Exactly one of them should get it.
// This runs in k6, not in Node. Run "npm run load:prepare" first.

const BASE_URL = __ENV.BASE_URL || "http://localhost:4000";
const { eventId, seatId, tokens } = JSON.parse(open("./.data/one-seat.json"));

const gotSeat = new Counter("got_seat");
const refused = new Counter("refused");
const failed = new Counter("failed");

export const options = {
  scenarios: {
    rush: {
      executor: "per-vu-iterations",
      vus: tokens.length,
      iterations: 1,
      maxDuration: "3m",
    },
  },
  thresholds: { got_seat: ["count==1"] },
};

export default function () {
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

  if (res.status === 201) gotSeat.add(1);
  else if (res.status === 409) refused.add(1);
  else failed.add(1);
}

export function handleSummary({ metrics }) {
  const count = (name) => (metrics[name] ? metrics[name].values.count : 0);
  const winners = count("got_seat");
  const slowest = Math.round(metrics.http_req_duration.values.max);
  const p95 = Math.round(metrics.http_req_duration.values["p(95)"]);

  return {
    stdout: `
${tokens.length} buyers wanted the same seat

  Got the seat:          ${winners}
  Told it was taken:     ${count("refused")}
  Failed another way:    ${count("failed")}
  95% answered within:   ${p95} ms (slowest: ${slowest} ms)

${winners === 1 ? "PASS: one seat, one buyer" : `FAIL: one seat went to ${winners} buyers`}
`,
  };
}

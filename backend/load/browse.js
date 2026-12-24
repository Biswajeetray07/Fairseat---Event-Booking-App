import { sleep } from "k6";
import http from "k6/http";
import { Counter, Trend } from "k6/metrics";

// Many visitors browse at the same time, and each one asks for the next page as soon as the
// last one arrives. Real visitors stop to read, so one of these stands for many of them.
// This runs in k6, not in Node. "npm run load:browse" starts it.

const BASE_URL = __ENV.BASE_URL;
const PAGE_SIZE = 12;
const { eventIds, words } = JSON.parse(open("./.data/browse.json"));

const times = {
  list: new Trend("list_time", true),
  event: new Trend("event_time", true),
  search: new Trend("search_time", true),
};
const failed = new Counter("failed");

export const options = {
  vus: Number(__ENV.VISITORS),
  duration: __ENV.DURATION,
  // Only the status is checked, and keeping the pages would cost k6 time and memory
  discardResponseBodies: true,
};

function pickFrom(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function visit(kind, path) {
  const res = http.get(`${BASE_URL}${path}`, { tags: { name: kind } });
  times[kind].add(res.timings.duration);
  if (res.status !== 200) failed.add(1);
}

export default function () {
  // Opening every connection at the same moment would test Windows, not the API
  if (__ITER === 0) sleep(Math.random());

  // Our guess at what visitors do: half open an event, and the rest look for one
  const choice = Math.random();
  if (choice < 0.5) visit("event", `/api/events/${pickFrom(eventIds)}`);
  else if (choice < 0.8) visit("list", `/api/events?limit=${PAGE_SIZE}`);
  else visit("search", `/api/events?limit=${PAGE_SIZE}&q=${encodeURIComponent(pickFrom(words))}`);
}

export function handleSummary({ metrics }) {
  const p95 = (name) => Math.round(metrics[name]?.values["p(95)"] ?? 0);

  return {
    // For measure-browsing.ts. The path starts from the folder that k6 was started in.
    "load/.data/browse-result.json": JSON.stringify({
      requestsPerSecond: Math.round(metrics.http_reqs.values.rate),
      failed: metrics.failed?.values.count ?? 0,
      listP95Ms: p95("list_time"),
      eventP95Ms: p95("event_time"),
      searchP95Ms: p95("search_time"),
    }),
  };
}

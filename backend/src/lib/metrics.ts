import { collectDefaultMetrics, Counter, Histogram, Registry } from "prom-client";

export const registry = new Registry();

collectDefaultMetrics({ register: registry });

export const httpRequestDuration = new Histogram({
  name: "http_request_duration_seconds",
  help: "Time taken to answer HTTP requests",
  labelNames: ["method", "route", "status"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry],
});

/** The result is "hit", "miss" or "unavailable" (Redis did not answer). */
export const cacheRequests = new Counter({
  name: "cache_requests_total",
  help: "Answers looked up in the cache",
  labelNames: ["result"] as const,
  registers: [registry],
});

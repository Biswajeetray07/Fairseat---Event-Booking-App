import { ApiError } from "./api";

const MAX_RETRIES = 3;

/** The server could not be reached (0), or it is down or too busy right now. */
const TEMPORARY_STATUSES = new Set([0, 502, 503, 504]);

function isTemporary(error: Error): boolean {
  if (!(error instanceof ApiError)) return false;
  // The server says REQUEST_IN_PROGRESS when the first of two identical requests is still running
  return TEMPORARY_STATUSES.has(error.status) || error.code === "REQUEST_IN_PROGRESS";
}

/**
 * Settings for a mutation that asks again when it gets no proper answer. We cannot know if the
 * first request was carried out, so only use this if sending it twice has the same result as
 * sending it once.
 */
export const RETRY_SAFELY = {
  retry: (failureCount: number, error: Error) => failureCount < MAX_RETRIES && isTemporary(error),
  // About 1, 2 and 4 seconds, plus a random part. Without it, everyone who was hit by the same
  // crash would come back at the same moment.
  retryDelay: (failureCount: number) => 1_000 * 2 ** failureCount + Math.random() * 1_000,
  // By default, a request made offline waits and is sent whenever the connection is back. Nobody
  // expects seats to be held an hour later, so it fails after the last try instead.
  networkMode: "always" as const,
};

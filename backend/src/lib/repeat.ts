import { logger } from "./logger.js";

/**
 * Runs a job now, and then again and again with a pause in between. A slow run never overlaps
 * with the next one, and a failed one is only logged. Returns a function that stops it. Await
 * that one to know that the last run has finished, but never inside the job itself.
 */
export function repeat(
  name: string,
  pauseMs: number,
  job: () => Promise<void>,
): () => Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  let lastRun = Promise.resolve();

  async function run(): Promise<void> {
    try {
      await job();
    } catch (err) {
      logger.error({ err, job: name }, "A background job failed. It will run again.");
    }
    if (!stopped) timer = setTimeout(start, pauseMs);
  }

  function start(): void {
    lastRun = run();
  }

  start();
  return () => {
    stopped = true;
    clearTimeout(timer);
    return lastRun;
  };
}

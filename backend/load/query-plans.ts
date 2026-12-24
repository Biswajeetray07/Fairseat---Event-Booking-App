import { execSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "../src/lib/prisma.js";

// Records how PostgreSQL carried out the API's real queries. The auto_explain module, loaded
// in docker-compose.yml, writes each plan to the log of the temporary database.

const READ_LOG = "docker compose --profile load logs --no-log-prefix load-db 2>&1";

/** From now on every query is a little slower, so measure times before calling this. */
export async function startRecordingPlans(): Promise<void> {
  await prisma.$executeRawUnsafe("ALTER SYSTEM SET auto_explain.log_analyze = on");
  await prisma.$executeRawUnsafe("ALTER SYSTEM SET auto_explain.log_buffers = on");
  await prisma.$executeRawUnsafe("ALTER SYSTEM SET auto_explain.log_min_duration = 0");
  await prisma.$queryRaw`SELECT pg_reload_conf()`;
  // Each connection reads the new settings on its own, a moment later
  await sleep(1000);
}

/** The plans of every query on the events table so far, oldest first. */
function readEventPlans(): string[] {
  const log = execSync(READ_LOG, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  // An entry starts with a date, and its other lines are indented
  return log
    .replaceAll("\r", "")
    .split(/\n(?=\d{4}-\d{2}-\d{2} )/)
    .filter((entry) => entry.includes("plan:") && /FROM (?:"public"\.)?"events"/.test(entry));
}

/**
 * Runs the search once and returns how PostgreSQL carried it out. Returns null if there is no
 * plan in the log, which happens when the search was stopped at its time limit.
 */
export async function recordPlan(runSearch: () => Promise<unknown>): Promise<string | null> {
  const countBefore = readEventPlans().length;
  await runSearch();

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const newPlans = readEventPlans().slice(countBefore);
    if (newPlans.length > 0) return newPlans.join("\n");
    await sleep(250);
  }
  return null;
}

import { exec, execSync, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

// Starts and stops the servers in cluster.yml.

const COMPOSE = "docker compose -f load/cluster.yml --profile load";
const API_SERVERS = ["api-1", "api-2", "api-3"];

const execAsync = promisify(exec);

function run(command: string): void {
  execSync(command, { stdio: "inherit" });
}

export function removeCluster(): void {
  run(`${COMPOSE} down --volumes`);
}

/** Git ignores this folder. */
export const LOGS_FOLDER = "load/logs";

/** Call this before removeCluster(), which deletes the logs together with the servers. */
export function saveClusterLogs(): void {
  mkdirSync(LOGS_FOLDER, { recursive: true });
  run(`${COMPOSE} logs --no-color --timestamps > ${LOGS_FOLDER}/cluster.log`);
}

/** Starts everything that the API servers need, but no API server yet. */
export function startServices(): void {
  removeCluster();
  run("docker build -t fairseat-api:local .");
  run(`${COMPOSE} up -d --wait load-db pgbouncer redis`);
  run("npx prisma migrate deploy");
}

/** Makes sure that this many API servers are running, and that Nginx uses all of them. */
export async function useServers(count: number, baseUrl: string): Promise<void> {
  run(`${COMPOSE} up -d --wait ${API_SERVERS.slice(0, count).join(" ")} nginx`);
  // It then looks for the servers again right away
  run(`${COMPOSE} restart nginx`);

  for (let attempt = 0; attempt < 60; attempt += 1) {
    if ((await findAnsweringServers(count * 3, baseUrl)) === count) return;
    await sleep(500);
  }
  throw new Error(`Nginx does not use ${count} servers`);
}

/** Runs a script from this folder inside Docker, next to Nginx, and passes on what it prints. */
export function runPeople(script: string, onLine: (line: string) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(`${COMPOSE} run --rm --no-deps -T people node --import tsx ${script}`, {
      shell: true,
      stdio: ["ignore", "pipe", "inherit"],
    });
    createInterface({ input: child.stdout }).on("line", onLine);
    child.on("error", reject);
    // Unlike "exit", this waits for the last line
    child.on("close", (exitCode) => {
      if (exitCode === 0) resolve();
      else reject(new Error(`${script} ended with exit code ${exitCode}`));
    });
  });
}

/** Nginx says in a header which server answered. Returns 0 if any request failed. */
async function findAnsweringServers(requestCount: number, baseUrl: string): Promise<number> {
  const servers = new Set<string | null>();
  for (let request = 0; request < requestCount; request += 1) {
    const res = await fetch(`${baseUrl}/healthz`).catch(() => null);
    if (!res?.ok) return 0;
    servers.add(res.headers.get("x-served-by"));
  }
  return servers.size;
}

/** Prepares it now, so that the crash itself takes as little time as possible. */
export async function prepareCrash(server: string): Promise<() => Promise<void>> {
  const { stdout } = await execAsync(`${COMPOSE} ps --quiet ${server}`);
  const id = stdout.trim();
  if (!id) throw new Error(`${server} is not running`);

  // Not a normal stop: the server gets no chance to finish anything
  return async () => {
    await execAsync(`docker kill ${id}`);
  };
}

/** A Docker container's name inside its own network is the start of its ID. */
export type Container = string;

export async function killContainer(container: Container): Promise<void> {
  await execAsync(`docker kill ${container}`);
}

/** Freezes every process in it. Nothing in the server can notice that time has passed. */
export async function pauseContainer(container: Container): Promise<void> {
  await execAsync(`docker pause ${container}`);
}

export async function unpauseContainer(container: Container): Promise<void> {
  await execAsync(`docker unpause ${container}`);
}

/** How many seconds of processor time these containers have used since they started. */
export async function readCpuSeconds(services: string[]): Promise<number> {
  const seconds = await Promise.all(
    services.map(async (service) => {
      const { stdout } = await execAsync(
        `${COMPOSE} exec -T ${service} cat /sys/fs/cgroup/cpu.stat`,
      );
      return Number(/usage_usec (\d+)/.exec(stdout)?.[1]) / 1_000_000;
    }),
  );
  return seconds.reduce((sum, value) => sum + value, 0);
}

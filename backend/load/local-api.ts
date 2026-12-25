import { execSync, spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { cache } from "../src/service/cache/cache.service.js";

// Starts the API on this computer for a load test, with a temporary Postgres in Docker.
// The settings come from local.env.

const START_DATABASE = "docker compose --profile load up -d --wait load-db";
const REMOVE_CONTAINERS =
  "docker compose --profile load rm --stop --force --volumes load-db load-redis";

function run(command: string): void {
  execSync(command, { stdio: "inherit" });
}

/** Unlike run(), this lets the API in this process keep answering while the command runs. */
export function runAlongside(command: string): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, { stdio: "inherit", shell: true });
    child.on("error", reject);
    child.on("exit", resolve);
  });
}

/** The API connects by itself, because it keeps trying. */
export async function startRedis(): Promise<void> {
  run("docker compose --profile load up -d load-redis");
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (cache.isReady()) return;
    await sleep(200);
  }
  throw new Error("The API could not connect to Redis");
}

/** As sudden as a crash. The API keeps answering in the meantime. */
export async function killRedis(): Promise<void> {
  await runAlongside("docker compose --profile load kill load-redis");
}

/** Creates the buyers and the seat. This also deletes everything from the round before. */
export async function prepareBuyers(count: number): Promise<void> {
  const exitCode = await runAlongside(`npx tsx load/prepare.ts ${count}`);
  if (exitCode !== 0) throw new Error("The buyers could not be created");
}

/** Returns false if the database contains something that must never happen. */
export async function checkInvariants(): Promise<boolean> {
  return (await runAlongside("npx tsx load/check-invariants.ts")) === 0;
}

export async function waitForApi(baseUrl: string): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const isUp = await fetch(`${baseUrl}/healthz`).then(
      (res) => res.ok,
      () => false,
    );
    if (isUp) return;
    await sleep(100);
  }
  throw new Error("The API did not start");
}

/** Runs the test while the API is up, then removes the database and ends this process. */
export async function withLocalApi(test: () => Promise<boolean>): Promise<never> {
  return withLocalDatabase(async (baseUrl) => {
    await import("../src/server.js");
    await waitForApi(baseUrl);
    return test();
  });
}

/** The same without the API, for a test that starts it by itself. */
export async function withLocalDatabase(
  test: (baseUrl: string) => Promise<boolean>,
): Promise<never> {
  const { BASE_URL: baseUrl, DATABASE_URL: databaseUrl } = process.env;
  if (!baseUrl || new URL(databaseUrl ?? "postgresql://none").hostname !== "localhost") {
    throw new Error("Start this through its npm script, so it uses the local database");
  }
  // A variable set in the terminal wins over local.env, so the API would start on another port
  if (process.env.PORT !== new URL(baseUrl).port) {
    throw new Error(
      `PORT is ${process.env.PORT} but should be ${new URL(baseUrl).port}. It is probably still set in this terminal. Run "Remove-Item Env:PORT" or open a new one.`,
    );
  }

  let passed = false;
  try {
    run(START_DATABASE);
    run("npx prisma migrate deploy");
    passed = await test(baseUrl);
  } catch (error) {
    console.error(error);
  } finally {
    run(REMOVE_CONTAINERS);
  }
  // The API would otherwise keep this process alive
  process.exit(passed ? 0 : 1);
}

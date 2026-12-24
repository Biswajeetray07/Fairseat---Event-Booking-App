import { execSync, spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

// Runs the whole one-seat test on this computer, with a temporary Postgres in Docker:
//
//   npm run load:local               1,000 buyers
//   npm run load:local -- 200        200 buyers

const START_DATABASE = "docker compose --profile load up -d --wait load-db";
const REMOVE_DATABASE = "docker compose --profile load rm --stop --force --volumes load-db";

function run(command: string): void {
  execSync(command, { stdio: "inherit" });
}

/** Unlike run(), this lets the API in this process keep answering while the command runs. */
function runAlongside(command: string): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, { stdio: "inherit", shell: true });
    child.on("error", reject);
    child.on("exit", resolve);
  });
}

async function startApi(baseUrl: string): Promise<void> {
  await import("../src/server.js");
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

async function runTest(): Promise<boolean> {
  const { BASE_URL: baseUrl, DATABASE_URL: databaseUrl } = process.env;
  if (!baseUrl || new URL(databaseUrl ?? "").hostname !== "localhost") {
    throw new Error('Start this with "npm run load:local", so it uses the local database');
  }

  run("npx prisma migrate deploy");
  run(`npx tsx load/prepare.ts ${Number(process.argv[2] ?? 1000)}`);
  await startApi(baseUrl);

  const rush = await runAlongside("k6 run --quiet load/one-seat.js");
  const invariants = await runAlongside("npx tsx load/check-invariants.ts");
  return rush === 0 && invariants === 0;
}

let passed = false;
try {
  run(START_DATABASE);
  passed = await runTest();
} catch (error) {
  console.error(error);
} finally {
  run(REMOVE_DATABASE);
}
// The API would otherwise keep this process alive
process.exit(passed ? 0 : 1);

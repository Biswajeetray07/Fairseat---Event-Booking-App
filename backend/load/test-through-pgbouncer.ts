import { execSync } from "node:child_process";

// Runs the tests through PgBouncer, with a temporary Postgres in Docker. PgBouncer can give every
// transaction another connection, so code that depends on keeping one fails here.
//
//   npm run test:pgbouncer                      every test
//   npm run test:pgbouncer -- src/modules/seats   only some

const LOGIN = "postgresql://postgres:local-only";
const DATABASE = "fairseat_test";

function run(command: string, env: Record<string, string> = {}): void {
  execSync(command, { stdio: "inherit", env: { ...process.env, ...env } });
}

/** How many transactions PgBouncer passed on, to be sure that the tests really went through it. */
function countTransactions(): number {
  const csv = execSync(
    `docker compose --profile load exec -T load-db psql ${LOGIN}@pgbouncer:6432/pgbouncer --csv -c "SHOW STATS_TOTALS"`,
    { encoding: "utf8" },
  );
  const [columns, ...rows] = csv
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(","));
  const database = columns.indexOf("database");
  const transactions = columns.indexOf("xact_count");
  if (database === -1 || transactions === -1) {
    throw new Error("PgBouncer shows its statistics in a different way than expected");
  }
  return Number(rows.find((values) => values[database] === DATABASE)?.[transactions] ?? 0);
}

let passed = false;
try {
  run("docker compose --profile load up -d --wait load-db pgbouncer redis");
  run(`npx vitest run ${process.argv.slice(2).join(" ")}`, {
    DATABASE_URL: `${LOGIN}@localhost:6432/${DATABASE}`,
    DIRECT_DATABASE_URL: `${LOGIN}@localhost:5433/${DATABASE}`,
  });

  const transactions = countTransactions();
  passed = transactions > 0;
  console.log(
    passed
      ? `\nPASS: every test passed, with ${transactions.toLocaleString("en")} transactions through PgBouncer`
      : "\nFAIL: the tests did not go through PgBouncer",
  );
} catch (error) {
  // The command has already shown what went wrong
  console.error(`\nFAIL: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  run("docker compose --profile load rm --stop --force --volumes pgbouncer load-db");
}
process.exitCode = passed ? 0 : 1;

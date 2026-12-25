import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";

// Runs one-seat.js and returns what happened to the buyers.

/** k6 ends with this code when a buyer count is wrong, and with others when it cannot run. */
const K6_TEST_FAILED = 99;

export interface RushResult {
  gotSeat: number;
  refused: number;
  failed: number;
  triedAgain: number;
  errors: string;
  p95Ms: number;
  slowestMs: number;
}

interface RushOptions {
  /** How often a buyer who gets an error asks again. */
  retries?: number;
  /** Called shortly before the rush, with the time at which every buyer asks for the seat. */
  onRush?: (rushAt: number) => void;
}

/** Run prepareBuyers() first. */
export async function runRush({ retries = 0, onRush }: RushOptions): Promise<RushResult> {
  const exitCode = await new Promise<number | null>((resolve, reject) => {
    const k6 = spawn("k6", ["run", "--quiet", "load/one-seat.js"], {
      stdio: ["ignore", "inherit", "pipe"],
      env: { ...process.env, ANNOUNCE_RUSH: "true", RETRIES: String(retries) },
    });
    k6.stderr.setEncoding("utf8").on("data", (text: string) => {
      const rushAt = /rush at (\d+)/.exec(text)?.[1];
      if (rushAt) onRush?.(Number(rushAt));
      else process.stderr.write(text);
    });
    k6.on("error", reject);
    k6.on("close", resolve);
  });
  if (exitCode !== 0 && exitCode !== K6_TEST_FAILED) throw new Error("k6 could not run");

  const file = new URL("./.data/one-seat-result.json", import.meta.url);
  return JSON.parse(await readFile(file, "utf8")) as RushResult;
}

import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { createLimit } from "./limit.js";

describe("createLimit", () => {
  it("never runs more tasks at once than allowed, and finishes all of them", async () => {
    const run = createLimit(3);
    let running = 0;
    let mostRunning = 0;

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        run(async () => {
          running += 1;
          mostRunning = Math.max(mostRunning, running);
          await sleep(2);
          running -= 1;
          return index;
        }),
      ),
    );

    expect(mostRunning).toBe(3);
    expect(results).toEqual(Array.from({ length: 20 }, (_, index) => index));
  });

  it("goes on after a task has failed", async () => {
    const run = createLimit(1);
    const failed = run(() => Promise.reject(new Error("broken")));
    const next = run(() => Promise.resolve("fine"));

    await expect(failed).rejects.toThrow("broken");
    await expect(next).resolves.toBe("fine");
  });
});

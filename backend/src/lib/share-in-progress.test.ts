import { describe, expect, it, vi } from "vitest";
import { shareInProgress, shareNextLoad } from "./share-in-progress.js";

/** A pretend database read. Every load waits until the test finishes or fails it. */
function setUpLoads() {
  const loads: { finish: (answer: string) => void; fail: (error: Error) => void }[] = [];
  const load = vi.fn(
    (_id: string) =>
      new Promise<string>((resolve, reject) => loads.push({ finish: resolve, fail: reject })),
  );
  return { load, loads };
}

describe("shareInProgress", () => {
  it("loads once for everyone who asks at the same moment, and again later", async () => {
    const { load, loads } = setUpLoads();
    const find = shareInProgress(load);

    const answers = [find("a"), find("a"), find("b")];
    expect(load).toHaveBeenCalledTimes(2);
    loads[0].finish("first a");
    loads[1].finish("b");
    expect(await Promise.all(answers)).toEqual(["first a", "first a", "b"]);

    const later = find("a");
    loads[2].finish("second a");
    expect(await later).toBe("second a");
  });
});

describe("shareNextLoad", () => {
  it("gives nobody an answer that was already being loaded when they asked", async () => {
    const { load, loads } = setUpLoads();
    const find = shareNextLoad(load);

    const early = find("a");
    const late = [find("a"), find("a"), find("a")];
    expect(load).toHaveBeenCalledTimes(1);

    loads[0].finish("before the change");
    expect(await early).toBe("before the change");
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    loads[1].finish("after the change");

    expect(await Promise.all(late)).toEqual(Array(3).fill("after the change"));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("still loads for the people waiting when the load before them fails", async () => {
    const { load, loads } = setUpLoads();
    const find = shareNextLoad(load);

    const early = find("a");
    const late = find("a");
    loads[0].fail(new Error("database down"));
    await expect(early).rejects.toThrow("database down");
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    loads[1].finish("answer");

    expect(await late).toBe("answer");
  });

  it("does not make people wait for another event", async () => {
    const { load, loads } = setUpLoads();
    const find = shareNextLoad(load);

    void find("a");
    const other = find("b");
    loads[1].finish("b");

    expect(await other).toBe("b");
  });
});

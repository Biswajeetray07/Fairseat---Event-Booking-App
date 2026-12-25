import { describe, expect, it, vi } from "vitest";
import { UnprocessableError } from "../../errors/app.error.js";
import { SeatTurns, type SeatHolders } from "./bookings.turns.js";

const EVENT = "event";
const TAKEN = { code: "SEAT_TAKEN" };

const wants = (userId: string, ...seatIds: number[]) => ({ userId, eventId: EVENT, seatIds });

/** Turns with a pretend database in which `holders` have their seats. */
function setUp(holders: SeatHolders = new Map()) {
  const findHolders = vi.fn(() => Promise.resolve(holders));
  return { findHolders, turns: new SeatTurns(findHolders) };
}

describe("SeatTurns", () => {
  it("tries once and looks once when 100 people want the same seat", async () => {
    const { turns, findHolders } = setUp();
    const attempt = vi.fn(() => Promise.resolve("booked"));

    const results = await Promise.allSettled(
      Array.from({ length: 100 }, (_, index) => turns.run(wants(`buyer-${index}`, 1), attempt)),
    );

    expect(results[0]).toEqual({ status: "fulfilled", value: "booked" });
    for (const result of results.slice(1)) {
      expect(result).toMatchObject({ status: "rejected", reason: TAKEN });
    }
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(findHolders).toHaveBeenCalledTimes(1);
  });

  it("does not try for a seat that someone else has, and names it", async () => {
    const { turns } = setUp(new Map([[2, "someone else"]]));
    const attempt = vi.fn(() => Promise.resolve("booked"));

    await expect(turns.run(wants("buyer", 1, 2), attempt)).rejects.toMatchObject({
      ...TAKEN,
      details: { seatIds: [2] },
    });
    expect(attempt).not.toHaveBeenCalled();
  });

  it("lets the same person ask twice, one after the other", async () => {
    const { turns } = setUp();
    let running = 0;
    const attempt = async () => {
      running += 1;
      expect(running).toBe(1);
      await Promise.resolve();
      running -= 1;
      return "booked";
    };

    const results = await Promise.all([
      turns.run(wants("buyer", 1), attempt),
      turns.run(wants("buyer", 1), attempt),
    ]);

    expect(results).toEqual(["booked", "booked"]);
  });

  it("lets the next person try when the first is refused for their own reasons", async () => {
    const { turns } = setUp();
    const overLimit = () => Promise.reject(new UnprocessableError("Too many tickets"));

    const first = turns.run(wants("first", 1), overLimit);
    const second = turns.run(wants("second", 1), () => Promise.resolve("booked"));

    await expect(first).rejects.toThrow("Too many tickets");
    await expect(second).resolves.toBe("booked");
  });

  it("tells everyone at once when the database fails, and works again afterwards", async () => {
    const { turns, findHolders } = setUp();
    findHolders.mockRejectedValueOnce(new Error("database down"));
    const attempt = () => Promise.resolve("booked");

    const results = await Promise.allSettled([
      turns.run(wants("first", 1), attempt),
      turns.run(wants("second", 1), attempt),
    ]);

    expect(results.map((result) => result.status)).toEqual(["rejected", "rejected"]);
    expect(findHolders).toHaveBeenCalledTimes(1);
    await expect(turns.run(wants("third", 1), attempt)).resolves.toBe("booked");
  });

  it("does not make people wait for seats they do not want", async () => {
    const { turns } = setUp();
    let finishFirst = (): void => undefined;
    const slow = () => new Promise<string>((resolve) => (finishFirst = () => resolve("first")));

    const first = turns.run(wants("first", 1), slow);
    await expect(turns.run(wants("second", 2), () => Promise.resolve("second"))).resolves.toBe(
      "second",
    );
    finishFirst();

    await expect(first).resolves.toBe("first");
  });
});

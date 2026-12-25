import { describe, expect, it } from "vitest";
import { describeRoom } from "./describe-room";
import { hasNewsFor, peopleAhead, statusAt } from "./turn";
import type { WaitingRoom, WaitingRoomProgress } from "./waiting-room.types";

const NOW = Date.parse("2027-03-14T12:00:00Z");
const at = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();
const HOUR_MS = 60 * 60_000;

function room(changes: Partial<WaitingRoom> = {}): WaitingRoom {
  return {
    opensAt: at(-HOUR_MS),
    salesOpenAt: at(0),
    status: "WAITING",
    joinedAt: at(-HOUR_MS),
    place: 50,
    peopleAhead: 30,
    expiresAt: null,
    serverTime: at(0),
    ...changes,
  };
}

const progress = (nextPlace: number | null): WaitingRoomProgress => ({
  nextPlace,
  lastPlace: 100,
  seats: "FREE",
});

describe("a turn", () => {
  it("ends by itself", () => {
    const invited = room({ status: "INVITED", expiresAt: at(1_000) });
    expect(statusAt(invited, NOW)).toBe("INVITED");
    expect(statusAt(invited, NOW + 1_000)).toBe("MISSED_TURN");
    const inside = room({ status: "INSIDE", expiresAt: at(1_000) });
    expect(statusAt(inside, NOW + 1_000)).toBe("TIME_OVER");
  });
});

describe("the place in line", () => {
  it("follows the live news, but never moves back", () => {
    expect(peopleAhead(room(), null)).toBe(30);
    expect(peopleAhead(room(), progress(40))).toBe(10);
    // Older news than the answer we already have
    expect(peopleAhead(room(), progress(5))).toBe(30);
    expect(peopleAhead(room(), progress(60))).toBe(0);
  });

  it("is unknown until the places are given out", () => {
    expect(peopleAhead(room({ place: null, peopleAhead: null }), progress(1))).toBeNull();
  });

  it("is only asked for again when there can be something new", () => {
    expect(hasNewsFor(room(), progress(50))).toBe(false);
    expect(hasNewsFor(room(), progress(51))).toBe(true);
    expect(hasNewsFor(room({ place: null }), progress(1))).toBe(true);
    expect(hasNewsFor(room(), { ...progress(51), seats: "SOLD_OUT" })).toBe(false);
  });
});

describe("the text of the waiting room", () => {
  const describeAt = (changes: Partial<WaitingRoom>, serverNow = NOW, isSoldOut = false) => {
    const current = room(changes);
    return describeRoom({
      room: current,
      status: statusAt(current, serverNow),
      ahead: peopleAhead(current, null),
      isSoldOut,
      serverNow,
      timeZone: "Asia/Kolkata",
    });
  };

  it("counts down to the opening, then shows how many are ahead", () => {
    const early = describeAt({ place: null, peopleAhead: null }, NOW - 65_000);
    expect(early.figure).toMatchObject({ value: "1:05", isTimer: true });
    expect(describeAt({}).figure).toMatchObject({ value: "30", isTimer: false });
    expect(describeAt({ peopleAhead: 0 }).title).toBe("You are next");
  });

  it("still tells someone inside to pick seats when the event looks sold out", () => {
    const inside = { status: "INSIDE", expiresAt: at(60_000) } as const;
    expect(describeAt(inside, NOW, true).title).toBe("You are in");
    expect(describeAt({}, NOW, true).title).toBe("This event is sold out");
  });

  it("gives the opening time as the clock at the venue shows it", () => {
    const { text } = describeAt({ status: "NOT_JOINED", place: null, opensAt: at(HOUR_MS) });
    // 13:00 UTC
    expect(text).toMatch(/6:30\spm/i);
  });
});

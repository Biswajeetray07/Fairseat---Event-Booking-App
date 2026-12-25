// What measure-waiting-room.ts and the people in waiting-crowd.ts have to agree on.

/** This many people keep their seat. The others hold one, let it go and leave. */
export const KEEPERS = 50;
/** One of the people is a bot. It asks this often for a place, and for a seat before its turn. */
export const BOT_JOINS = 300;
export const BOT_HOLDS = 100;

/** The line of output that starts with this holds a CrowdResult as JSON. */
export const RESULT_PREFIX = "RESULT ";

export interface CrowdResult {
  botUserId: string;
  botHoldsRefused: number;
  /** How long each person waited for the answer. */
  joinMs: number[];
  repeatedWhileJoining: number;
  /** Counted from the moment the sale opened, like finishedMs. */
  placeKnownMs: number[];
  finishedMs: number;
  requestsRepeated: number;
  streamsReopened: number;
  reasons: [reason: string, times: number][];
  troubleLines: string[];
}

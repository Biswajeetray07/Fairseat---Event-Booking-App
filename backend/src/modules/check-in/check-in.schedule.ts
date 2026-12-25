import { returnsCloseAt } from "../ticket-returns/ticket-returns.schedule.js";

/**
 * People can be let in from the moment that returns close. A ticket that was used can therefore
 * never be sold to someone from the waitlist.
 */
export function checkInOpensAt(startsAt: Date): Date {
  return returnsCloseAt(startsAt);
}

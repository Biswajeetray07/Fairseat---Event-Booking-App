/** Leaves the last buyer a day to plan, and the seller a day to know that they keep the ticket. */
export const CLOSES_BEFORE_EVENT_MS = 24 * 60 * 60 * 1000;

/** From then on, no ticket is taken back and nobody can join the waitlist. */
export function returnsCloseAt(startsAt: Date): Date {
  return new Date(startsAt.getTime() - CLOSES_BEFORE_EVENT_MS);
}

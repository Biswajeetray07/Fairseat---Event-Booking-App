/** Leaves the last buyer a day to plan, and the seller a day to know that they keep the ticket. */
export const CLOSES_BEFORE_EVENT_MS = 24 * 60 * 60 * 1000;

interface OpenReturn {
  withdrawnAt: Date | null;
  /** Only the offers that were not closed yet. Their time may have run out. */
  offers: { expiresAt: Date }[];
}

/**
 * Once the seller wants the ticket back, the return only counts until the person who is deciding
 * is done. Nothing has to run at that moment.
 */
export function isStillOnOffer({ withdrawnAt, offers }: OpenReturn, now: Date): boolean {
  return withdrawnAt === null || offers.some((offer) => offer.expiresAt > now);
}

/** From then on, no ticket is taken back and nobody can join the waitlist. */
export function returnsCloseAt(startsAt: Date): Date {
  return new Date(startsAt.getTime() - CLOSES_BEFORE_EVENT_MS);
}

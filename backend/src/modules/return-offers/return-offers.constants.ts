/** How long someone from the waitlist has to buy the ticket before it goes to the next person. */
export const OFFER_LIFETIME_MS = 10 * 60 * 1000;

/**
 * Missing an offer only costs someone their place if our email went out with at least this much
 * time left. Otherwise they may never have known about it.
 */
export const FAIR_NOTICE_MS = 5 * 60 * 1000;

/** How many returned tickets one run looks at. The next run takes the rest. */
export const RETURN_BATCH_SIZE = 100;

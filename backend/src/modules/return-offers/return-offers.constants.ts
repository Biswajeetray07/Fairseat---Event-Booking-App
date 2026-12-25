/** How long someone from the waitlist has to buy the ticket before it goes to the next person. */
export const OFFER_LIFETIME_MS = 10 * 60 * 1000;

/** How long to wait before an email is tried again. Longer than one try can take. */
export const EMAIL_RETRY_SECONDS = 60;

/** How many emails one server sends at a time. */
export const EMAIL_BATCH_SIZE = 10;

/** How many returned tickets one run looks at. The next run takes the rest. */
export const RETURN_BATCH_SIZE = 100;

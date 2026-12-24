/** A payment cannot be started when the hold is about to run out. */
export const MIN_TIME_LEFT_MS = 60 * 1000;

/**
 * How long the provider's page accepts money, counted from when the payment was created.
 * Stripe wants at least 30 minutes from when it is asked, which can be up to 10 minutes later.
 */
export const CHECKOUT_LIFETIME_MS = 45 * 60 * 1000;

/** How long an unfinished request keeps its idempotency key. Longer than the request can take. */
export const KEY_LOCK_MS = 60 * 1000;

/** After this, sending an old key again counts as a new request. */
export const KEY_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** How long to wait for the provider's message before asking the provider ourselves. */
export const PAYMENT_CHECK_SECONDS = 2 * 60;

/** The wait before a refund is sent again. It doubles after every attempt, up to about an hour. */
export const REFUND_RETRY_SECONDS = 30;

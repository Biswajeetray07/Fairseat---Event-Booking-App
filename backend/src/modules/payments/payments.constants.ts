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

/**
 * How long we remember which messages of the provider were handled. Stripe repeats one for up to 3
 * days. An even later repeat does no harm, because a payment is only settled once.
 */
export const WEBHOOK_EVENT_KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/** How long to wait for the provider's message before asking the provider ourselves. */
export const PAYMENT_CHECK_SECONDS = 2 * 60;

/** How many payments or refunds a job takes at a time. */
export const JOB_BATCH_SIZE = 10;

/** The wait before a refund is tried or asked about again. It doubles every time, up to an hour. */
export const REFUND_RETRY_SECONDS = 30;

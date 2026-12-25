/** How many emails one server sends at a time. */
export const EMAIL_BATCH_SIZE = 10;

/**
 * The wait before an email is tried again. Longer than one try can take, so two servers never
 * send the same one at once. It doubles every time, up to an hour.
 */
export const EMAIL_RETRY_SECONDS = 60;
export const EMAIL_MAX_RETRY_SECONDS = 60 * 60;

/** After this many tries, about 6 hours, we give up. The row stays, so that we can look into it. */
export const EMAIL_MAX_ATTEMPTS = 12;

/** How long we remember what was sent. */
export const EMAIL_KEPT_MS = 30 * 24 * 60 * 60 * 1000;

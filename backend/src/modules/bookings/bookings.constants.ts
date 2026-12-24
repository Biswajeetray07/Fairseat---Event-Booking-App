/** How long a buyer has to pay before other people can take the seats. */
export const HOLD_DURATION_MS = 10 * 60 * 1000;

/**
 * How often one person can hold seats for an event without paying. Otherwise they could keep
 * the best seats blocked by holding them again and again.
 */
export const UNPAID_HOLD_LIMIT = 3;
export const UNPAID_HOLD_WINDOW_MS = 30 * 60 * 1000;

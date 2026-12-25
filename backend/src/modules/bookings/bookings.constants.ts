/** How long a buyer has to pay before other people can take the seats. */
export const HOLD_DURATION_MS = 10 * 60 * 1000;

/**
 * How often one person can hold seats for an event without paying. Otherwise they could keep
 * the best seats blocked by holding them again and again. The window has to be longer than all
 * of these holds together, or there would always be another one left when the last one ends.
 */
export const UNPAID_HOLD_LIMIT = 3;
export const UNPAID_HOLD_WINDOW_MS = 60 * 60 * 1000;

// The first three are starting guesses. Load tests decide if they stay.

/** At most this many people pick seats at the same time. */
export const MAX_PICKING = 200;

/** How long someone has to come in once it is their turn. */
export const ENTER_SECONDS = 2 * 60;

/** How long someone inside can pick seats. Paying has its own 10 minutes after that. */
export const PICK_SECONDS = 10 * 60;

/** How often the leader looks for free places, and every server for news to show. */
export const CHECK_INTERVAL_MS = 1000;

/** The job in the leases table, and how long a crashed leader still blocks the others. */
export const LEADER_JOB = "waiting-room";
export const LEADER_SECONDS = 5;

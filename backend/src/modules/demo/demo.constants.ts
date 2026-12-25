import { env } from "../../config/env.js";

export const DEMO_SEATS = 100;
export const DEMO_BUYERS = env.DEMO_BUYERS;
/** They count as buyers too, once they are let in like everyone else. */
export const DEMO_BOTS = 20;
/** How often each bot asks for a place in line, and for a seat before it is its turn. */
export const BOT_TRIES = 10;

/** A run that takes longer is stopped. */
export const RUN_LIMIT_SECONDS = 120;
/** The pause after a run, so that nobody can keep the server busy with this all day. */
export const COOLDOWN_SECONDS = 60;
/** A server that crashed never says that its run is over. After this, a new one can start. */
export const LOST_RUN_SECONDS = 180;

/** Leaves some database connections for real visitors. */
export const DEMO_CONNECTIONS = Math.max(1, Math.floor(env.DATABASE_POOL_SIZE * 0.6));

/** How many of the simulated buyers change their mind instead of paying. */
export const GIVE_BACK_SHARE = 0.15;

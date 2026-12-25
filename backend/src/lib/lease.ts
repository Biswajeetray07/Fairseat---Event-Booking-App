import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { logger } from "./logger.js";
import { prisma } from "./prisma.js";

/**
 * Chooses one leader among the API servers for a job. The leader has the job for a few seconds
 * and has to keep asking for it. If it crashes, another server takes over once that time is up.
 *
 * A server can freeze and wake up later, still believing that it leads. That is why every new
 * leader gets a higher token, and the job itself must check in the database that its token is
 * still the newest one.
 *
 * It is a row with a time limit and not a lock on a database connection, because PgBouncer gives
 * every transaction a different connection.
 */
export class Lease {
  private readonly name: string;
  private readonly seconds: number;
  private readonly holder = `${hostname()}:${randomUUID().slice(0, 8)}`;
  private token: number | null = null;

  constructor(name: string, seconds: number) {
    this.name = name;
    this.seconds = seconds;
  }

  /** Becomes or stays the leader and returns the token. Null while another server leads. */
  async acquire(): Promise<number | null> {
    const rows = await prisma.$queryRaw<{ token: number }[]>`
      INSERT INTO leases AS current (name, holder, token, "expiresAt")
      VALUES (
        ${this.name}, ${this.holder}, 1,
        clock_timestamp() + ${this.seconds}::int * interval '1 second'
      )
      ON CONFLICT (name) DO UPDATE
      SET holder = EXCLUDED.holder,
          "expiresAt" = EXCLUDED."expiresAt",
          token = CASE
            WHEN current.holder = EXCLUDED.holder THEN current.token
            ELSE current.token + 1
          END
      WHERE current.holder = EXCLUDED.holder OR current."expiresAt" <= clock_timestamp()
      RETURNING token
    `;
    const token = rows[0]?.token ?? null;
    if (token !== this.token) {
      const { name: job, holder } = this;
      if (token === null) logger.warn({ job, holder }, "Another server leads this job now");
      else logger.info({ job, holder, token }, "This server leads this job now");
    }
    this.token = token;
    return token;
  }

  /** Lets another server take over at once instead of waiting for the time to run out. */
  async release(): Promise<void> {
    if (this.token === null) return;
    this.token = null;
    await prisma.$executeRaw`
      UPDATE leases SET "expiresAt" = clock_timestamp()
      WHERE name = ${this.name} AND holder = ${this.holder}
    `;
  }
}

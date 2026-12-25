import type { EmailKind, EmailStatus, Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import {
  EMAIL_BATCH_SIZE,
  EMAIL_MAX_RETRY_SECONDS,
  EMAIL_RETRY_SECONDS,
} from "./emails.constants.js";

type Tx = Prisma.TransactionClient;

export interface DueEmail {
  id: string;
  kind: EmailKind;
  subjectId: string;
  /** Including this one. */
  attempts: number;
}

/**
 * The outbox: emails we have promised to send. An email is saved in the same transaction as the
 * change it is about, so there is never one without the other. Jobs send them afterwards.
 */
export class EmailsRepository {
  /** `subjectId` is what the email is about, see EmailKind. Nothing gets the same email twice. */
  async enqueue(tx: Tx, kind: EmailKind, subjectId: string): Promise<void> {
    await tx.outboxEmail.createMany({ data: [{ kind, subjectId }], skipDuplicates: true });
  }

  /**
   * Takes the next emails to send. SKIP LOCKED lets several servers do this at once without
   * taking the same one. Moving the next time forward means that an email is picked up again if
   * this server crashes before it has sent it.
   */
  async claimDue(): Promise<DueEmail[]> {
    return prisma.$queryRaw<DueEmail[]>`
      WITH due AS MATERIALIZED (
        SELECT id FROM outbox_emails
        WHERE status = 'WAITING' AND "nextAttemptAt" <= clock_timestamp()
        ORDER BY "nextAttemptAt"
        LIMIT ${EMAIL_BATCH_SIZE}::int
        FOR UPDATE SKIP LOCKED
      )
      UPDATE outbox_emails e
      SET attempts = e.attempts + 1,
          "nextAttemptAt" = clock_timestamp()
            + LEAST(
                ${EMAIL_RETRY_SECONDS}::int * power(2, LEAST(e.attempts, 10)),
                ${EMAIL_MAX_RETRY_SECONDS}::int
              ) * interval '1 second'
      FROM due
      WHERE e.id = due.id
      RETURNING e.id, e.kind, e."subjectId", e.attempts
    `;
  }

  async close(id: string, status: Exclude<EmailStatus, "WAITING">): Promise<void> {
    await prisma.outboxEmail.updateMany({
      where: { id, status: "WAITING" },
      data: { status, closedAt: new Date() },
    });
  }

  async deleteClosedBefore(cutoff: Date): Promise<number> {
    const { count } = await prisma.outboxEmail.deleteMany({
      where: { status: { not: "WAITING" }, closedAt: { lt: cutoff } },
    });
    return count;
  }
}

export const emailsRepository = new EmailsRepository();

import { logger } from "../../lib/logger.js";
import { repeat } from "../../lib/repeat.js";
import { emailService } from "../../service/email/email.service.js";
import { EMAIL_BATCH_SIZE, EMAIL_MAX_ATTEMPTS } from "./emails.constants.js";
import { prepareEmail } from "./emails.content.js";
import { emailsRepository, type DueEmail } from "./emails.repository.js";

const INTERVAL_MS = 5_000;

/** Sends everything in the outbox that is due. An email that fails is tried again later. */
export async function sendDueEmails(): Promise<void> {
  let claimed: DueEmail[];
  do {
    claimed = await emailsRepository.claimDue();
    await Promise.all(claimed.map(sendEmail));
  } while (claimed.length === EMAIL_BATCH_SIZE);
}

async function sendEmail({ id, kind, subjectId, attempts }: DueEmail): Promise<void> {
  try {
    const email = await prepareEmail(kind, subjectId);
    if (!email) return await emailsRepository.close(id, "SKIPPED");

    await emailService.send(email.to, email.content);
    // If we crash right before this, the person gets the same email twice
    await emailsRepository.close(id, "SENT");
  } catch (err) {
    // The full error can contain the address
    const { name, code } = err as { name?: string; code?: string };
    const details = { emailId: id, kind, attempts, error: { name, code } };
    if (attempts < EMAIL_MAX_ATTEMPTS) {
      logger.warn(details, "Could not send an email. It will be tried again.");
      return;
    }
    logger.error(details, "Gave up on an email");
    await emailsRepository.close(id, "FAILED");
  }
}

/** Runs now and then every 5 seconds. Returns a function that stops it. */
export function startEmails(): () => Promise<void> {
  return repeat("emails", INTERVAL_MS, sendDueEmails);
}

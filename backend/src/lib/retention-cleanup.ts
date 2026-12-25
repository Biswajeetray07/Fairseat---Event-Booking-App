import { PASSWORD_RESET_KEPT_MS } from "../modules/auth/auth.constants.js";
import { authRepository } from "../modules/auth/auth.repository.js";
import { EMAIL_KEPT_MS } from "../modules/emails/emails.constants.js";
import { emailsRepository } from "../modules/emails/emails.repository.js";
import { idempotencyRepository } from "../modules/payments/idempotency.repository.js";
import { KEY_LIFETIME_MS, WEBHOOK_EVENT_KEPT_MS } from "../modules/payments/payments.constants.js";
import { paymentsRepository } from "../modules/payments/payments.repository.js";
import { logger } from "./logger.js";
import { repeat } from "./repeat.js";

const INTERVAL_MS = 60 * 60 * 1000;

interface RetentionCleanupResult {
  sessions: number;
  pendingRegistrations: number;
  passwordResets: number;
  idempotencyKeys: number;
  emails: number;
  webhookEvents: number;
}

/**
 * Deletes sessions, sign-ups, reset codes and idempotency keys that expired before `cutoff`, and
 * the record of old emails and of messages from the payment provider.
 * Returns null if it failed. The next run picks up whatever is left.
 */
export async function runRetentionCleanup(
  cutoff = new Date(),
): Promise<RetentionCleanupResult | null> {
  try {
    const result = {
      sessions: await authRepository.deleteExpiredSessions(cutoff),
      pendingRegistrations: await authRepository.deleteExpiredPendingRegistrations(cutoff),
      passwordResets: await authRepository.deleteExpiredPasswordResets(
        new Date(cutoff.getTime() - PASSWORD_RESET_KEPT_MS),
      ),
      idempotencyKeys: await idempotencyRepository.deleteCreatedBefore(
        new Date(cutoff.getTime() - KEY_LIFETIME_MS),
      ),
      emails: await emailsRepository.deleteClosedBefore(new Date(cutoff.getTime() - EMAIL_KEPT_MS)),
      webhookEvents: await paymentsRepository.deleteWebhookEventsBefore(
        new Date(cutoff.getTime() - WEBHOOK_EVENT_KEPT_MS),
      ),
    };
    logger.info(result, "Deleted expired records");
    return result;
  } catch (err) {
    logger.error({ err }, "Could not delete expired records");
    return null;
  }
}

/** Cleans up now and then every hour. Returns a function that stops it. */
export function startRetentionCleanup(): () => Promise<void> {
  return repeat("retention cleanup", INTERVAL_MS, async () => {
    await runRetentionCleanup();
  });
}

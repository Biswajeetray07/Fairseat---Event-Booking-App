import { authRepository } from "../modules/auth/auth.repository.js";
import { idempotencyRepository } from "../modules/payments/idempotency.repository.js";
import { KEY_LIFETIME_MS } from "../modules/payments/payments.constants.js";
import { logger } from "./logger.js";

const INTERVAL_MS = 60 * 60 * 1000;

interface RetentionCleanupResult {
  sessions: number;
  pendingRegistrations: number;
  passwordResets: number;
  idempotencyKeys: number;
}

/**
 * Deletes sessions, sign-ups, reset codes and idempotency keys that expired before `cutoff`.
 * Returns null if it failed. The next run picks up whatever is left.
 */
export async function runRetentionCleanup(
  cutoff = new Date(),
): Promise<RetentionCleanupResult | null> {
  try {
    const result = {
      sessions: await authRepository.deleteExpiredSessions(cutoff),
      pendingRegistrations: await authRepository.deleteExpiredPendingRegistrations(cutoff),
      passwordResets: await authRepository.deleteExpiredPasswordResets(cutoff),
      idempotencyKeys: await idempotencyRepository.deleteCreatedBefore(
        new Date(cutoff.getTime() - KEY_LIFETIME_MS),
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
export function startRetentionCleanup(): () => void {
  void runRetentionCleanup();
  const timer = setInterval(() => void runRetentionCleanup(), INTERVAL_MS);
  return () => clearInterval(timer);
}

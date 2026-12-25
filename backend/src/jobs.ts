import { startRetentionCleanup } from "./lib/retention-cleanup.js";
import { startEmails } from "./modules/emails/emails.jobs.js";
import { startPaymentJobs } from "./modules/payments/payments.jobs.js";
import { startReturnOffers } from "./modules/return-offers/return-offers.jobs.js";

/**
 * Starts the work that no visitor is waiting for: emails, refunds, returned tickets and cleaning
 * up. Any number of servers can run it at once, because the database gives each piece of work to
 * one of them. Returns a function that stops it and waits until the current work is done.
 */
export function startJobs(): () => Promise<void> {
  const stops = [startRetentionCleanup(), startPaymentJobs(), startReturnOffers(), startEmails()];
  return async () => {
    await Promise.all(stops.map((stop) => stop()));
  };
}

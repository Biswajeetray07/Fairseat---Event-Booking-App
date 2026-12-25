import { logger } from "../../lib/logger.js";
import { paymentProvider } from "../../service/payment/payment.service.js";
import { JOB_BATCH_SIZE } from "./payments.constants.js";
import { paymentsRepository, type OpenPayment } from "./payments.repository.js";
import { paymentsService } from "./payments.service.js";

const INTERVAL_MS = 10_000;

/** Sends the refunds we owe. One that fails is tried again later, with a longer wait. */
export async function sendDueRefunds(): Promise<void> {
  for (const refund of await paymentsRepository.claimDueRefunds()) {
    const { id, amount, attempts, providerPaymentId } = refund;
    try {
      // If we crash right after this, the next attempt uses the same key and refunds nothing more
      const progress = await paymentProvider.refund({
        providerPaymentId,
        amount,
        idempotencyKey: id,
      });
      if (progress === "SUCCEEDED") await paymentsRepository.markRefunded(id);
      else logger.info({ refundId: id, attempts }, "A refund is pending. We will ask again.");
    } catch (err) {
      logger.error({ err, refundId: id, attempts }, "Could not send a refund. It will be retried.");
    }
  }
}

/**
 * Asks the provider about payments whose message never arrived, and closes the checkout page of
 * everyone whose hold is over. Otherwise they could still pay for seats they no longer have.
 */
export async function checkOpenPayments(): Promise<void> {
  let claimed: OpenPayment[];
  do {
    claimed = await paymentsRepository.claimOpenPayments();
    await Promise.all(claimed.map(checkPayment));
    // After a rush, many holds end at the same time, so go on until nothing is left
  } while (claimed.length === JOB_BATCH_SIZE);
}

async function checkPayment({ id, providerPaymentId, isTooLate }: OpenPayment): Promise<void> {
  try {
    const { status, ...paid } = isTooLate
      ? await paymentProvider.closeCheckout(providerPaymentId)
      : await paymentProvider.getPayment(providerPaymentId);
    if (status === "SUCCEEDED") await paymentsService.handlePaid(paid);
    if (status === "EXPIRED") await paymentsRepository.markFailed(id);
  } catch (err) {
    logger.error({ err, paymentId: id }, "Could not check a payment. It will be retried.");
  }
}

/** Runs both jobs now and then every 10 seconds. Returns a function that stops them. */
export function startPaymentJobs(): () => void {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;

  async function run(): Promise<void> {
    try {
      await sendDueRefunds();
      await checkOpenPayments();
    } catch (err) {
      logger.error({ err }, "The payment jobs could not run");
    }
    // Starts the wait only now, so a slow run never overlaps with the next one
    if (!stopped) timer = setTimeout(() => void run(), INTERVAL_MS);
  }

  void run();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

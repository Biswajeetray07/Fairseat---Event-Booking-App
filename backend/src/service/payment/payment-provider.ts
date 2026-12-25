import type { IncomingHttpHeaders } from "node:http";

/** A payment the provider says was made. Amounts are in the smallest unit, so paise for INR. */
export interface PaidPayment {
  /** Our own ID, which we gave the provider when the checkout was created. */
  paymentId: string;
  providerPaymentId: string;
  amount: number;
  currency: string;
}

export interface ProviderPayment extends PaidPayment {
  status: "PENDING" | "SUCCEEDED" | "EXPIRED";
}

/** Pending: the provider has accepted the refund, but the money is not on its way yet. */
export type RefundProgress = "PENDING" | "SUCCEEDED";

/** The message a provider sends us when a payment succeeds. */
export interface PaidEvent extends PaidPayment {
  /** The same when the provider sends the message again. */
  eventId: string;
}

export interface CheckoutRequest {
  paymentId: string;
  amount: number;
  currency: string;
  description: string;
  /** Where the provider sends the buyer after paying. */
  successUrl: string;
  /** Where the provider sends the buyer who goes back without paying. */
  cancelUrl: string;
  /** When the checkout page should stop accepting money. */
  expiresAt: Date;
}

export interface RefundRequest {
  providerPaymentId: string;
  amount: number;
  /** Sending the same key again never refunds twice. */
  idempotencyKey: string;
}

/** What every payment provider must be able to do. Every method throws if it does not work. */
export interface PaymentProvider {
  /** Calling this again for the same payment returns the same checkout. */
  createCheckout(
    request: CheckoutRequest,
  ): Promise<{ providerPaymentId: string; checkoutUrl: string }>;
  getPayment(providerPaymentId: string): Promise<ProviderPayment>;
  /**
   * Stops the checkout page from taking money, and says how the payment ended. The buyer may
   * have paid just before. Closing a page again is fine.
   */
  closeCheckout(providerPaymentId: string): Promise<ProviderPayment>;
  /** Sends the refund, or says how it is going if it was sent before. */
  refund(request: RefundRequest): Promise<RefundProgress>;
  /** Refuses a message the provider did not send. Null if it is not about a finished payment. */
  readWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): PaidEvent | null;
}

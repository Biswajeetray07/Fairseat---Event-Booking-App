import type { IncomingHttpHeaders } from "node:http";
import type Stripe from "stripe";
import { BadRequestError } from "../../errors/app.error.js";
import type {
  CheckoutRequest,
  PaidEvent,
  PaidPayment,
  PaymentProvider,
  ProviderPayment,
  RefundProgress,
  RefundRequest,
} from "./payment-provider.js";

type StripeClient = Pick<Stripe, "checkout" | "refunds" | "webhooks">;

/** Both mean that money may have arrived. Slower payment methods send the second one later. */
const PAID_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
]);

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

function toPaidPayment(session: Stripe.Checkout.Session): PaidPayment {
  const { client_reference_id: paymentId, id, amount_total: amount, currency } = session;
  if (!paymentId || amount === null || !currency) {
    throw new Error(`Stripe checkout ${id} was not created by FairSeat`);
  }
  return { paymentId, providerPaymentId: id, amount, currency: currency.toUpperCase() };
}

function toProviderPayment(session: Stripe.Checkout.Session): ProviderPayment {
  const paid = toPaidPayment(session);
  if (session.payment_status === "paid") return { ...paid, status: "SUCCEEDED" };
  return { ...paid, status: session.status === "expired" ? "EXPIRED" : "PENDING" };
}

function hasFailed({ status }: Stripe.Refund): boolean {
  return status === "failed" || status === "canceled";
}

/** Real checkout pages by Stripe. env.ts only accepts sandbox keys, so no money ever moves. */
export class StripeProvider implements PaymentProvider {
  private readonly stripe: StripeClient;
  private readonly webhookSecret: string;

  constructor(stripe: StripeClient, webhookSecret: string) {
    this.stripe = stripe;
    this.webhookSecret = webhookSecret;
  }

  async createCheckout(request: CheckoutRequest) {
    const { paymentId, amount, currency, description, successUrl, cancelUrl, expiresAt } = request;

    // Stripe refuses a repeated key if anything else differs, so every value here must come
    // out the same when we ask again for the same payment
    const session = await this.stripe.checkout.sessions.create(
      {
        mode: "payment",
        client_reference_id: paymentId,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: currency.toLowerCase(),
              unit_amount: amount,
              product_data: { name: description },
            },
          },
        ],
        payment_intent_data: { description },
        // Always charge the price and currency from our database
        adaptive_pricing: { enabled: false },
        success_url: successUrl,
        cancel_url: cancelUrl,
        expires_at: Math.floor(expiresAt.getTime() / 1000),
      },
      { idempotencyKey: `checkout-${paymentId}` },
    );

    if (!session.url) throw new Error(`Stripe checkout ${session.id} has no page`);
    return { providerPaymentId: session.id, checkoutUrl: session.url };
  }

  async getPayment(providerPaymentId: string): Promise<ProviderPayment> {
    return toProviderPayment(await this.stripe.checkout.sessions.retrieve(providerPaymentId));
  }

  async closeCheckout(providerPaymentId: string): Promise<ProviderPayment> {
    const { sessions } = this.stripe.checkout;
    try {
      return toProviderPayment(await sessions.expire(providerPaymentId));
    } catch (error) {
      // Stripe refuses if the page is not open any more: the buyer has paid, or it was closed before
      const session = await sessions.retrieve(providerPaymentId);
      if (session.status === "open") throw error;
      return toProviderPayment(session);
    }
  }

  async refund(request: RefundRequest): Promise<RefundProgress> {
    const { providerPaymentId, amount, idempotencyKey: refundId } = request;
    const session = await this.stripe.checkout.sessions.retrieve(providerPaymentId);
    const intent = session.payment_intent;
    const intentId = typeof intent === "string" ? intent : intent?.id;
    if (!intentId) throw new Error(`Stripe checkout ${providerPaymentId} has no payment`);

    // Look it up first. Stripe answers a repeated key with its first answer, so a refund that
    // was pending then would still look pending long after the money was sent.
    const refunds = await this.stripe.refunds.list({ payment_intent: intentId, limit: 100 });
    const sent = refunds.data.filter((refund) => refund.metadata?.refundId === refundId);
    let refund = sent.find((one) => !hasFailed(one));

    try {
      refund ??= await this.stripe.refunds.create(
        { payment_intent: intentId, amount, metadata: { refundId } },
        // A new key after a refund that failed, or Stripe would only repeat that it failed
        { idempotencyKey: `refund-${refundId}-${sent.length + 1}` },
      );
    } catch (error) {
      // Refunded in another way, such as by hand in Stripe's dashboard
      if (hasCode(error, "charge_already_refunded")) return "SUCCEEDED";
      throw error;
    }

    if (hasFailed(refund)) {
      throw new Error(`Stripe could not refund checkout ${providerPaymentId}: ${refund.status}`);
    }
    return refund.status === "succeeded" ? "SUCCEEDED" : "PENDING";
  }

  readWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): PaidEvent | null {
    let event: Stripe.Event;
    try {
      const signature = String(headers["stripe-signature"] ?? "");
      event = this.stripe.webhooks.constructEvent(rawBody, signature, this.webhookSecret);
    } catch {
      throw new BadRequestError("The signature is not valid", { code: "INVALID_SIGNATURE" });
    }

    if (!PAID_EVENTS.has(event.type)) return null;
    const session = event.data.object as Stripe.Checkout.Session;
    // Unpaid: the buyer chose a slow payment method, and a second message will follow.
    // No reference: a checkout in the same Stripe account that has nothing to do with us.
    if (session.payment_status !== "paid" || !session.client_reference_id) return null;
    return { ...toPaidPayment(session), eventId: event.id };
  }
}

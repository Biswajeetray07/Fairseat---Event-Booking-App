import type { IncomingHttpHeaders } from "node:http";
import type Stripe from "stripe";
import { BadRequestError } from "../../errors/app.error.js";
import type {
  CheckoutRequest,
  PaidEvent,
  PaidPayment,
  PaymentProvider,
  ProviderPayment,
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

/** Real checkout pages by Stripe. env.ts only accepts sandbox keys, so no money ever moves. */
export class StripeProvider implements PaymentProvider {
  private readonly stripe: StripeClient;
  private readonly webhookSecret: string;

  constructor(stripe: StripeClient, webhookSecret: string) {
    this.stripe = stripe;
    this.webhookSecret = webhookSecret;
  }

  async createCheckout(request: CheckoutRequest) {
    const { paymentId, amount, currency, description, returnUrl, expiresAt } = request;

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
        success_url: returnUrl,
        cancel_url: returnUrl,
        expires_at: Math.floor(expiresAt.getTime() / 1000),
      },
      { idempotencyKey: `checkout-${paymentId}` },
    );

    if (!session.url) throw new Error(`Stripe checkout ${session.id} has no page`);
    return { providerPaymentId: session.id, checkoutUrl: session.url };
  }

  async getPayment(providerPaymentId: string): Promise<ProviderPayment> {
    const session = await this.stripe.checkout.sessions.retrieve(providerPaymentId);
    const paid = toPaidPayment(session);

    if (session.payment_status === "paid") return { ...paid, status: "SUCCEEDED" };
    return { ...paid, status: session.status === "expired" ? "EXPIRED" : "PENDING" };
  }

  async refund({ providerPaymentId, amount, idempotencyKey }: RefundRequest): Promise<void> {
    const session = await this.stripe.checkout.sessions.retrieve(providerPaymentId);
    const intent = session.payment_intent;
    const intentId = typeof intent === "string" ? intent : intent?.id;
    if (!intentId) throw new Error(`Stripe checkout ${providerPaymentId} has no payment`);

    try {
      const { status } = await this.stripe.refunds.create(
        { payment_intent: intentId, amount },
        { idempotencyKey: `refund-${idempotencyKey}` },
      );
      if (status === "failed" || status === "canceled") {
        throw new Error(`Stripe could not refund checkout ${providerPaymentId}: ${status}`);
      }
    } catch (error) {
      // Stripe forgets old keys after a day. We always refund in full, so this means it is done.
      if (!hasCode(error, "charge_already_refunded")) throw error;
    }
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

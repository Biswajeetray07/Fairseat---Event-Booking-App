import Stripe from "stripe";
import { env } from "../../config/env.js";
import { FakePayProvider } from "./fake-pay.provider.js";
import type { PaymentProvider } from "./payment-provider.js";
import { StripeProvider } from "./stripe.provider.js";

const STRIPE_TIMEOUT_MS = 10_000;

function createProvider(): PaymentProvider {
  if (env.PAYMENT_PROVIDER === "fake-pay") {
    return new FakePayProvider(env.FAKE_PAY_URL, env.FAKE_PAY_SECRET);
  }

  const { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET } = env;
  if (!STRIPE_SECRET_KEY || !STRIPE_WEBHOOK_SECRET) throw new Error("Stripe is not set up");
  const stripe = new Stripe(STRIPE_SECRET_KEY, {
    timeout: STRIPE_TIMEOUT_MS,
    maxNetworkRetries: 1,
  });
  return new StripeProvider(stripe, STRIPE_WEBHOOK_SECRET);
}

/** The provider the app uses. The rest of the code only knows the PaymentProvider interface. */
export const paymentProvider = createProvider();

import { env } from "../../config/env.js";
import { FakePayProvider } from "./fake-pay.provider.js";
import type { PaymentProvider } from "./payment-provider.js";

/** The provider the app uses. The rest of the code only knows the PaymentProvider interface. */
export const paymentProvider: PaymentProvider = new FakePayProvider(
  env.FAKE_PAY_URL,
  env.FAKE_PAY_SECRET,
);

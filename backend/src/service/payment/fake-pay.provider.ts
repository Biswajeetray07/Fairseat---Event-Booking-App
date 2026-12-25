import type { IncomingHttpHeaders } from "node:http";
import { z } from "zod";
import { BadRequestError } from "../../errors/app.error.js";
import { isValidSignature, SIGNATURE_HEADER } from "./fake-pay.signature.js";
import type {
  CheckoutRequest,
  PaidEvent,
  PaymentProvider,
  ProviderPayment,
  RefundProgress,
  RefundRequest,
} from "./payment-provider.js";

const TIMEOUT_MS = 10_000;

const paidPayment = z.object({
  paymentId: z.string(),
  providerPaymentId: z.string(),
  amount: z.int(),
  currency: z.string(),
});
const providerPayment = paidPayment.extend({
  status: z.enum(["PENDING", "SUCCEEDED", "EXPIRED"]),
});
const paidEvent = paidPayment.extend({ eventId: z.string().min(1) });
const refund = z.object({ status: z.enum(["PENDING", "SUCCEEDED"]) });
const checkout = z.object({ providerPaymentId: z.string(), checkoutUrl: z.string() });

/** Talks to the fake payment provider in backend/fake-pay, over HTTP like a real one. */
export class FakePayProvider implements PaymentProvider {
  private readonly baseUrl: string;
  private readonly secret: string;

  constructor(baseUrl: string, secret: string) {
    this.baseUrl = baseUrl;
    this.secret = secret;
  }

  async createCheckout(request: CheckoutRequest) {
    return checkout.parse(await this.call("POST", "/v1/checkouts", request));
  }

  async getPayment(providerPaymentId: string): Promise<ProviderPayment> {
    const path = `/v1/payments/${encodeURIComponent(providerPaymentId)}`;
    return providerPayment.parse(await this.call("GET", path));
  }

  async closeCheckout(providerPaymentId: string): Promise<ProviderPayment> {
    const path = `/v1/checkouts/${encodeURIComponent(providerPaymentId)}/close`;
    return providerPayment.parse(await this.call("POST", path));
  }

  async refund(request: RefundRequest): Promise<RefundProgress> {
    return refund.parse(await this.call("POST", "/v1/refunds", request)).status;
  }

  readWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): PaidEvent {
    const body = rawBody.toString("utf8");
    if (!isValidSignature(this.secret, body, headers[SIGNATURE_HEADER])) {
      throw new BadRequestError("The signature is not valid", { code: "INVALID_SIGNATURE" });
    }
    return paidEvent.parse(JSON.parse(body));
  }

  private async call(method: "GET" | "POST", path: string, body?: object): Promise<unknown> {
    const response = await fetch(new URL(path, this.baseUrl), {
      method,
      headers: { Authorization: `Bearer ${this.secret}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`FakePay answered ${response.status} to ${method} ${path}`);
    return response.json();
  }
}

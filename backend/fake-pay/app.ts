import { randomUUID } from "node:crypto";
import express from "express";
import { z } from "zod";
import { SIGNATURE_HEADER, signMessage } from "../src/service/payment/fake-pay.signature.js";
import { checkoutPage, messagePage } from "./checkout-page.js";

// A payment provider for development and tests. No real money, and it asks for no card.
// It keeps everything in memory, so restarting it forgets every payment.

const CHECKOUT_LIFETIME_MS = 30 * 60 * 1000;
const LATE_WEBHOOK_MS = 15_000;
const WEBHOOK_TIMEOUT_MS = 10_000;
/** How long to wait before each new try when our API does not answer a webhook with success. */
const DEFAULT_RETRY_DELAYS_MS = [5_000, 30_000, 2 * 60_000];

export interface FakePayment {
  providerPaymentId: string;
  paymentId: string;
  amount: number;
  currency: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
  paid: boolean;
  /** Our API asked to stop taking money. */
  closed: boolean;
  createdAt: number;
  /** One amount per idempotency key. */
  refunds: Map<string, number>;
}

interface FakePayOptions {
  /** Where the buyer's browser can reach this server. */
  baseUrl: string;
  webhookUrl: string;
  secret: string;
  /** Tests that crash our API make these shorter. */
  retryDelaysMs?: number[];
}

const checkoutRequest = z.object({
  paymentId: z.string().min(1),
  amount: z.int().positive(),
  currency: z.string().length(3),
  description: z.string(),
  successUrl: z.url(),
  cancelUrl: z.url(),
});
const refundRequest = z.object({
  providerPaymentId: z.string(),
  amount: z.int().positive(),
  idempotencyKey: z.string().min(1),
});
const payRequest = z.object({
  webhook: z.enum(["once", "repeated", "late", "never"]).default("once"),
});

export function createFakePay({
  baseUrl,
  webhookUrl,
  secret,
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
}: FakePayOptions) {
  const payments = new Map<string, FakePayment>();
  /** Tests change these to see how our API handles a provider with problems. */
  const problems = { checkoutsFail: false, refundsFail: false, refundsPending: false };

  const statusOf = (payment: FakePayment) => {
    if (payment.paid) return "SUCCEEDED";
    const isTooOld = Date.now() - payment.createdAt > CHECKOUT_LIFETIME_MS;
    return payment.closed || isTooOld ? "EXPIRED" : "PENDING";
  };

  /** What our API gets to know about a payment. */
  const describe = (payment: FakePayment) => {
    const { paymentId, providerPaymentId, amount, currency } = payment;
    return { paymentId, providerPaymentId, amount, currency, status: statusOf(payment) };
  };

  async function sendWebhook(payment: FakePayment, attempt = 0): Promise<void> {
    const body = JSON.stringify({
      eventId: `evt_${payment.providerPaymentId}`,
      paymentId: payment.paymentId,
      providerPaymentId: payment.providerPaymentId,
      amount: payment.amount,
      currency: payment.currency,
    });
    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [SIGNATURE_HEADER]: signMessage(secret, body),
        },
        body,
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      });
      if (response.ok) return;
    } catch {
      // Our API is not running or too slow. Try again below.
    }
    if (attempt < retryDelaysMs.length) {
      setTimeout(() => void sendWebhook(payment, attempt + 1), retryDelaysMs[attempt]).unref();
    }
  }

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));

  // ─── What our API calls ───

  app.use("/v1", (req, res, next) => {
    if (req.headers.authorization === `Bearer ${secret}`) next();
    else res.status(401).json({ error: "Wrong secret" });
  });

  app.post("/v1/checkouts", (req, res) => {
    if (problems.checkoutsFail) {
      res.status(500).json({ error: "Pretending to be broken" });
      return;
    }

    const request = checkoutRequest.parse(req.body);
    let payment = [...payments.values()].find(({ paymentId }) => paymentId === request.paymentId);
    if (!payment) {
      payment = {
        ...request,
        providerPaymentId: `pay_${randomUUID()}`,
        paid: false,
        closed: false,
        createdAt: Date.now(),
        refunds: new Map(),
      };
      payments.set(payment.providerPaymentId, payment);
    }

    const { providerPaymentId } = payment;
    res.json({
      providerPaymentId,
      checkoutUrl: new URL(`/checkout/${providerPaymentId}`, baseUrl).href,
    });
  });

  app.get("/v1/payments/:id", (req, res) => {
    const payment = payments.get(req.params.id);
    if (payment) res.json(describe(payment));
    else res.status(404).json({ error: "Payment not found" });
  });

  app.post("/v1/checkouts/:id/close", (req, res) => {
    const payment = payments.get(req.params.id);
    if (!payment) {
      res.status(404).json({ error: "Payment not found" });
      return;
    }

    // A payment that was already made stays made
    payment.closed = true;
    res.json(describe(payment));
  });

  app.post("/v1/refunds", (req, res) => {
    if (problems.refundsFail) {
      res.status(500).json({ error: "Pretending to be broken" });
      return;
    }

    const { providerPaymentId, amount, idempotencyKey } = refundRequest.parse(req.body);
    const payment = payments.get(providerPaymentId);
    if (!payment?.paid) {
      res.status(404).json({ error: "There is no paid payment with this ID" });
      return;
    }

    if (!payment.refunds.has(idempotencyKey)) {
      const refunded = [...payment.refunds.values()].reduce((sum, value) => sum + value, 0);
      if (refunded + amount > payment.amount) {
        res.status(409).json({ error: "This is more than what was paid" });
        return;
      }
      payment.refunds.set(idempotencyKey, amount);
    }
    res.json({ status: problems.refundsPending ? "PENDING" : "SUCCEEDED" });
  });

  // ─── What the buyer sees ───

  app.get("/checkout/:id", (req, res) => {
    const payment = payments.get(req.params.id);
    if (!payment) {
      res.status(404).send(messagePage("This checkout does not exist"));
      return;
    }

    const status = statusOf(payment);
    if (status === "PENDING") res.send(checkoutPage(payment));
    else if (status === "SUCCEEDED") res.send(messagePage("This is already paid"));
    else res.status(410).send(messagePage("This checkout has closed"));
  });

  app.post("/checkout/:id/pay", (req, res) => {
    const payment = payments.get(req.params.id);
    if (!payment || statusOf(payment) === "EXPIRED") {
      res.status(410).send(messagePage("This checkout has closed"));
      return;
    }

    const { webhook } = payRequest.parse(req.body ?? {});
    if (!payment.paid) {
      payment.paid = true;
      if (webhook === "once") void sendWebhook(payment);
      if (webhook === "repeated") for (let i = 0; i < 5; i += 1) void sendWebhook(payment);
      if (webhook === "late") setTimeout(() => void sendWebhook(payment), LATE_WEBHOOK_MS);
    }
    res.redirect(303, payment.successUrl);
  });

  return { app, payments, problems };
}

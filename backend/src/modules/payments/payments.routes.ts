import express, { Router } from "express";
import { env } from "../../config/env.js";
import { authenticate } from "../../middleware/authenticate.js";
import { paymentsController } from "./payments.controller.js";
import { checkPaymentLimit, payLimit } from "./payments.rate-limits.js";

/** /api/bookings/:id/payment: the owner of the booking. */
export const paymentsRouter = Router();

paymentsRouter.post("/:id/payment", authenticate, payLimit, paymentsController.start);
paymentsRouter.post(
  "/:id/payment/check",
  authenticate,
  checkPaymentLimit,
  paymentsController.check,
);

/**
 * /api/webhooks: called by the payment provider, which signs its messages instead of logging
 * in. The signature covers the exact bytes, so the body must not be parsed as JSON first.
 */
export const webhooksRouter = Router();

// Only the provider in use has an address here: /fake-pay or /stripe
webhooksRouter.post(
  `/${env.PAYMENT_PROVIDER}`,
  express.raw({ type: "application/json", limit: "100kb" }),
  paymentsController.webhook,
);

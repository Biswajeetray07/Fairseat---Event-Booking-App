import express, { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { paymentsController } from "./payments.controller.js";

/** /api/bookings/:id/payment: the owner of the booking. */
export const paymentsRouter = Router();

paymentsRouter.post("/:id/payment", authenticate, paymentsController.start);

/**
 * /api/webhooks: called by the payment provider, which signs its messages instead of logging
 * in. The signature covers the exact bytes, so the body must not be parsed as JSON first.
 */
export const webhooksRouter = Router();

webhooksRouter.post(
  "/fake-pay",
  express.raw({ type: "application/json", limit: "100kb" }),
  paymentsController.webhook,
);

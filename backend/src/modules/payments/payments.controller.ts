import type { Request, Response } from "express";
import { BadRequestError } from "../../errors/app.error.js";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type { PaymentDTO } from "./payments.dto.js";
import { paymentsService } from "./payments.service.js";
import { idempotencyKeySchema } from "./payments.validator.js";

export class PaymentsController {
  /** POST /api/bookings/:id/payment */
  start = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const key = idempotencyKeySchema.safeParse(req.get("Idempotency-Key"));
    if (!key.success) {
      throw new BadRequestError("Send an Idempotency-Key header with a random UUID", {
        code: "IDEMPOTENCY_KEY_REQUIRED",
      });
    }

    const payment = await paymentsService.start(currentUser(req).id, req.params.id, key.data);
    sendSuccess<PaymentDTO>(res, payment, 201);
  };

  /** POST /api/bookings/:id/payment/check */
  check = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    await paymentsService.check(currentUser(req).id, req.params.id);
    sendSuccess<null>(res, null);
  };

  /** POST /api/webhooks/fake-pay or /api/webhooks/stripe */
  webhook = async (req: Request, res: Response): Promise<void> => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    await paymentsService.handleWebhook(rawBody, req.headers);
    sendSuccess(res, { received: true });
  };
}

export const paymentsController = new PaymentsController();

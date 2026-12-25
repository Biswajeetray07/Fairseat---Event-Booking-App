import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type { BookingDTO } from "../bookings/bookings.dto.js";
import { offerPurchase } from "./return-offers.purchase.js";
import { returnOffersService } from "./return-offers.service.js";

type OfferRequest = Request<{ id: string }>;

export class ReturnOffersController {
  /** POST /api/return-offers/:id/booking */
  reserve = async (req: OfferRequest, res: Response): Promise<void> => {
    const booking = await offerPurchase.reserve(currentUser(req).id, req.params.id);
    sendSuccess<BookingDTO>(res, booking, 201);
  };

  /** DELETE /api/return-offers/:id */
  decline = async (req: OfferRequest, res: Response): Promise<void> => {
    await returnOffersService.decline(currentUser(req).id, req.params.id);
    sendSuccess(res, null);
  };
}

export const returnOffersController = new ReturnOffersController();

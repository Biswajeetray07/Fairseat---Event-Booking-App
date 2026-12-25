import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import { returnOffersService } from "./return-offers.service.js";

export class ReturnOffersController {
  /** DELETE /api/return-offers/:id */
  decline = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    await returnOffersService.decline(currentUser(req).id, req.params.id);
    sendSuccess(res, null);
  };
}

export const returnOffersController = new ReturnOffersController();

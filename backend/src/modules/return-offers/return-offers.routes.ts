import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { holdLimit } from "../bookings/bookings.rate-limits.js";
import { returnOffersController } from "./return-offers.controller.js";

/** /api/return-offers: only for the person the ticket is offered to. */
export const returnOffersRouter = Router();

returnOffersRouter.post("/:id/booking", authenticate, holdLimit, returnOffersController.reserve);
returnOffersRouter.delete("/:id", authenticate, returnOffersController.decline);

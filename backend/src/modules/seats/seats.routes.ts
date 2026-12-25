import { Router } from "express";
import { openStreamLimit } from "../../middleware/open-stream-limit.js";
import { seatsController } from "./seats.controller.js";
import { seatMapLimit } from "./seats.rate-limits.js";

/** /api/events/:id/seats: open to everyone, published events only. */
export const seatsRouter = Router();

seatsRouter.get("/:id/seats", seatMapLimit, seatsController.listForEvent);
seatsRouter.get("/:id/seats/stream", seatMapLimit, openStreamLimit, seatsController.stream);

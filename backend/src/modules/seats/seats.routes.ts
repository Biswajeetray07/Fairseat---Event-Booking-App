import { Router } from "express";
import { seatsController } from "./seats.controller.js";

/** /api/events/:id/seats: open to everyone, published events only. */
export const seatsRouter = Router();

seatsRouter.get("/:id/seats", seatsController.listForEvent);
seatsRouter.get("/:id/seats/stream", seatsController.stream);

import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { ticketsController } from "./tickets.controller.js";

/** /api/tickets: a signed-in user's own tickets. */
export const ticketsRouter = Router();

ticketsRouter.use(authenticate);

ticketsRouter.get("/", ticketsController.listOwn);
ticketsRouter.get("/:id", ticketsController.getOwn);

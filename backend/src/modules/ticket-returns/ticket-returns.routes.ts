import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { ticketReturnsController } from "./ticket-returns.controller.js";
import { returnLimit } from "./ticket-returns.rate-limits.js";

/** /api/tickets/:id/return: only for the ticket's owner. */
export const ticketReturnsRouter = Router();

ticketReturnsRouter.get("/:id/return", authenticate, ticketReturnsController.getOwn);
ticketReturnsRouter.post("/:id/return", authenticate, returnLimit, ticketReturnsController.list);
ticketReturnsRouter.delete("/:id/return", authenticate, ticketReturnsController.withdraw);

import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validateQuery } from "../../middleware/validate.middleware.js";
import { ticketsController } from "./tickets.controller.js";
import { pdfLimit } from "./tickets.rate-limits.js";
import { eventPdfQuerySchema } from "./tickets.validator.js";

/** /api/tickets: a signed-in user's own tickets. */
export const ticketsRouter = Router();

ticketsRouter.use(authenticate);

ticketsRouter.get("/", ticketsController.listOwn);
// Before "/:id", which would take "pdf" for the ID of a ticket
ticketsRouter.get(
  "/pdf",
  pdfLimit,
  validateQuery(eventPdfQuerySchema),
  ticketsController.getEventPdf,
);
ticketsRouter.get("/:id", ticketsController.getOwn);
ticketsRouter.get("/:id/pdf", pdfLimit, ticketsController.getPdf);

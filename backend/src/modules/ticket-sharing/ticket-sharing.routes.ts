import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.middleware.js";
import { ticketSharingController } from "./ticket-sharing.controller.js";
import { previewLimit, shareLimit } from "./ticket-sharing.rate-limits.js";
import { claimTicketSchema } from "./ticket-sharing.validator.js";

/** /api/tickets/:id/share: only for the ticket's owner. */
export const ticketSharingRouter = Router();

ticketSharingRouter.post("/:id/share", authenticate, shareLimit, ticketSharingController.share);
ticketSharingRouter.delete("/:id/share", authenticate, ticketSharingController.stopSharing);

/** /api/ticket-claims: for whoever has the link. */
export const ticketClaimsRouter = Router();

ticketClaimsRouter.post(
  "/preview",
  previewLimit,
  validate(claimTicketSchema),
  ticketSharingController.preview,
);
ticketClaimsRouter.post(
  "/",
  authenticate,
  shareLimit,
  validate(claimTicketSchema),
  ticketSharingController.claim,
);

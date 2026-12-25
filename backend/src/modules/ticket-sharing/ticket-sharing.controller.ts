import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type { ClaimedTicketDTO, ShareLinkDTO, SharedTicketDTO } from "./ticket-sharing.dto.js";
import { ticketSharingService } from "./ticket-sharing.service.js";
import type { ClaimTicketInput } from "./ticket-sharing.validator.js";

type TicketRequest = Request<{ id: string }>;

export class TicketSharingController {
  /** POST /api/tickets/:id/share */
  share = async (req: TicketRequest, res: Response): Promise<void> => {
    const link = await ticketSharingService.share(currentUser(req).id, req.params.id);
    sendSuccess<ShareLinkDTO>(res, link, 201);
  };

  /** DELETE /api/tickets/:id/share */
  stopSharing = async (req: TicketRequest, res: Response): Promise<void> => {
    await ticketSharingService.stopSharing(currentUser(req).id, req.params.id);
    sendSuccess<null>(res, null);
  };

  /** POST /api/ticket-claims/preview: a POST, because a token in the address would be logged. */
  preview = async (req: Request, res: Response): Promise<void> => {
    const { token } = req.body as ClaimTicketInput;
    sendSuccess<SharedTicketDTO>(res, await ticketSharingService.preview(token));
  };

  /** POST /api/ticket-claims */
  claim = async (req: Request, res: Response): Promise<void> => {
    const { token } = req.body as ClaimTicketInput;
    const claimed = await ticketSharingService.claim(currentUser(req).id, token);
    sendSuccess<ClaimedTicketDTO>(res, claimed);
  };
}

export const ticketSharingController = new TicketSharingController();

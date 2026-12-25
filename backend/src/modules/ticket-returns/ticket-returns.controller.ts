import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type { TicketReturnDTO } from "./ticket-returns.dto.js";
import { ticketReturnsService } from "./ticket-returns.service.js";

type TicketRequest = Request<{ id: string }>;

export class TicketReturnsController {
  /** GET /api/tickets/:id/return */
  getOwn = async (req: TicketRequest, res: Response): Promise<void> => {
    const ticketReturn = await ticketReturnsService.getOwn(currentUser(req).id, req.params.id);
    sendSuccess<TicketReturnDTO>(res, ticketReturn);
  };

  /** POST /api/tickets/:id/return */
  list = async (req: TicketRequest, res: Response): Promise<void> => {
    const ticketReturn = await ticketReturnsService.list(currentUser(req).id, req.params.id);
    sendSuccess<TicketReturnDTO>(res, ticketReturn);
  };

  /** DELETE /api/tickets/:id/return */
  withdraw = async (req: TicketRequest, res: Response): Promise<void> => {
    const ticketReturn = await ticketReturnsService.withdraw(currentUser(req).id, req.params.id);
    sendSuccess<TicketReturnDTO>(res, ticketReturn);
  };
}

export const ticketReturnsController = new TicketReturnsController();

import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type { TicketDTO } from "./tickets.dto.js";
import { ticketsService } from "./tickets.service.js";

export class TicketsController {
  /** GET /api/tickets */
  listOwn = async (req: Request, res: Response): Promise<void> => {
    sendSuccess<TicketDTO[]>(res, await ticketsService.listOwn(currentUser(req).id));
  };

  /** GET /api/tickets/:id */
  getOwn = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    sendSuccess<TicketDTO>(res, await ticketsService.getOwn(req.params.id, currentUser(req).id));
  };
}

export const ticketsController = new TicketsController();

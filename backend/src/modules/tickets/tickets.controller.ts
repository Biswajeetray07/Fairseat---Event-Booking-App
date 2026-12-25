import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type { TicketDTO } from "./tickets.dto.js";
import { ticketsService } from "./tickets.service.js";
import type { TicketPdfQuery } from "./tickets.validator.js";

export class TicketsController {
  /** GET /api/tickets */
  listOwn = async (req: Request, res: Response): Promise<void> => {
    sendSuccess<TicketDTO[]>(res, await ticketsService.listOwn(currentUser(req).id));
  };

  /** GET /api/tickets/:id */
  getOwn = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    sendSuccess<TicketDTO>(res, await ticketsService.getOwn(req.params.id, currentUser(req).id));
  };

  /** GET /api/tickets/:id/pdf */
  getPdf = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const { timeZone } = res.locals.validatedQuery as TicketPdfQuery;
    const pdf = await ticketsService.getPdf(req.params.id, currentUser(req).id, timeZone);
    res
      .set({
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="fairseat-ticket.pdf"',
        // Whoever has the file has the ticket, so no copy may stay behind on the way
        "Cache-Control": "private, no-store",
      })
      .send(pdf);
  };
}

export const ticketsController = new TicketsController();

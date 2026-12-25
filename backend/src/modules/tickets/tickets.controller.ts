import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type { TicketDTO } from "./tickets.dto.js";
import { ticketsService } from "./tickets.service.js";
import type { EventPdfQuery } from "./tickets.validator.js";

function sendPdf(res: Response, pdf: Buffer, fileName: string): void {
  res
    .set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      // Whoever has the file has the ticket, so no copy may stay behind on the way
      "Cache-Control": "private, no-store",
    })
    .send(pdf);
}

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
    const pdf = await ticketsService.getPdf(req.params.id, currentUser(req).id);
    sendPdf(res, pdf, "fairseat-ticket.pdf");
  };

  /** GET /api/tickets/pdf?eventId= */
  getEventPdf = async (req: Request, res: Response): Promise<void> => {
    const { eventId } = res.locals.validatedQuery as EventPdfQuery;
    const pdf = await ticketsService.getEventPdf(eventId, currentUser(req).id);
    sendPdf(res, pdf, "fairseat-tickets.pdf");
  };
}

export const ticketsController = new TicketsController();

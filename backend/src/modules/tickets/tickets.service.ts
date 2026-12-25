import { NotFoundError } from "../../errors/app.error.js";
import { ticketsPdf } from "../../templates/pdf/ticket.template.js";
import { toTicketDTO, type TicketDTO } from "./tickets.dto.js";
import { ticketsRepository } from "./tickets.repository.js";

export class TicketsService {
  async listOwn(userId: string): Promise<TicketDTO[]> {
    return (await ticketsRepository.findByOwner(userId)).map(toTicketDTO);
  }

  async getOwn(id: string, userId: string): Promise<TicketDTO> {
    const ticket = await ticketsRepository.findOwned(id, userId);
    if (!ticket) throw new NotFoundError("Ticket not found");
    return toTicketDTO(ticket);
  }

  /**
   * Made again every time and never stored. A stored file would show an old code after the
   * ticket was shared, and would have to be protected and deleted.
   */
  async getPdf(id: string, userId: string): Promise<Buffer> {
    return ticketsPdf([await this.getOwn(id, userId)]);
  }

  /** All tickets that this person has for one event, in one file. */
  async getEventPdf(eventId: string, userId: string): Promise<Buffer> {
    const tickets = await ticketsRepository.findByOwner(userId, eventId);
    if (tickets.length === 0) throw new NotFoundError("You have no tickets for this event");
    return ticketsPdf(tickets.map(toTicketDTO));
  }
}

export const ticketsService = new TicketsService();

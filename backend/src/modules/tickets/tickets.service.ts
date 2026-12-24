import { NotFoundError } from "../../errors/app.error.js";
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
}

export const ticketsService = new TicketsService();

import { BadRequestError, ConflictError, NotFoundError } from "../../errors/app.error.js";
import {
  toEventDetailDTO,
  toEventStatsDTO,
  toEventSummaryDTO,
  type EventDetailDTO,
  type EventPageDTO,
  type EventStatsDTO,
  type EventSummaryDTO,
} from "./events.dto.js";
import { eventsRepository, type EventDetailRecord } from "./events.repository.js";
import type { CreateEventInput, ListEventsQuery, UpdateEventInput } from "./events.validator.js";

function fieldError(field: string, message: string): BadRequestError {
  return new BadRequestError("Validation failed", { details: [{ field, message }] });
}

function checkSaleOpensBeforeStart(event: { salesOpenAt: Date; startsAt: Date }): void {
  if (event.salesOpenAt >= event.startsAt) {
    throw fieldError("salesOpenAt", "Sales must open before the event starts");
  }
}

function alreadyPublishedError(): ConflictError {
  return new ConflictError("A published event can no longer be changed", {
    code: "EVENT_PUBLISHED",
  });
}

export class EventsService {
  // ─── For everyone ──────────────────────────────────────────────────────────

  async listUpcoming(query: ListEventsQuery): Promise<EventPageDTO> {
    const rows = await eventsRepository.findUpcoming(query);
    const page = rows.slice(0, query.limit);
    const hasMore = rows.length > query.limit;

    return {
      events: page.map(toEventSummaryDTO),
      nextCursor: hasMore ? page[page.length - 1].id : null,
    };
  }

  /** Answers 404 for a draft, so nobody can tell that it exists. */
  async getPublished(id: string): Promise<EventDetailDTO> {
    const event = await eventsRepository.findPublishedById(id);
    if (!event) throw new NotFoundError("Event not found");
    return toEventDetailDTO(event);
  }

  // ─── For the event's organizer ─────────────────────────────────────────────

  async listOwn(organizerId: string): Promise<EventSummaryDTO[]> {
    const events = await eventsRepository.findByOrganizer(organizerId);
    return events.map(toEventSummaryDTO);
  }

  async getOwn(id: string, organizerId: string): Promise<EventDetailDTO> {
    return toEventDetailDTO(await this.findOwned(id, organizerId));
  }

  /** Seats sold and money made. Only for the organizer of the event. */
  async getStats(id: string, organizerId: string): Promise<EventStatsDTO> {
    await this.findOwned(id, organizerId);
    return toEventStatsDTO(await eventsRepository.findSalesByTier(id));
  }

  async create(organizerId: string, input: CreateEventInput): Promise<EventDetailDTO> {
    checkSaleOpensBeforeStart(input);

    const { layout, ...fields } = input;
    return toEventDetailDTO(await eventsRepository.create(organizerId, fields, layout));
  }

  async update(id: string, organizerId: string, input: UpdateEventInput): Promise<EventDetailDTO> {
    const event = await this.findOwned(id, organizerId);
    if (event.status === "PUBLISHED") throw alreadyPublishedError();

    const { layout, ...changes } = input;
    checkSaleOpensBeforeStart({
      salesOpenAt: changes.salesOpenAt ?? event.salesOpenAt,
      startsAt: changes.startsAt ?? event.startsAt,
    });

    const updated = await eventsRepository.updateDraft(id, organizerId, changes, layout);
    // It was published after the check above
    if (!updated) throw alreadyPublishedError();
    return toEventDetailDTO(updated);
  }

  /** Publishing twice is fine: the second time changes nothing. */
  async publish(id: string, organizerId: string): Promise<EventDetailDTO> {
    const event = await this.findOwned(id, organizerId);
    if (event.status === "DRAFT") {
      if (event.startsAt <= new Date()) {
        throw fieldError("startsAt", "The event must start in the future");
      }
      await eventsRepository.publish(id, organizerId);
    }
    return this.getOwn(id, organizerId);
  }

  private async findOwned(id: string, organizerId: string): Promise<EventDetailRecord> {
    const event = await eventsRepository.findOwned(id, organizerId);
    if (!event) throw new NotFoundError("Event not found");
    return event;
  }
}

export const eventsService = new EventsService();

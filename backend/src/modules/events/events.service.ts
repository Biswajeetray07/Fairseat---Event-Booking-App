import { env } from "../../config/env.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableError,
} from "../../errors/app.error.js";
import { logger } from "../../lib/logger.js";
import { QueryTooSlowError } from "../../lib/query-time-limit.js";
import { objectStorage } from "../../service/storage/storage.service.js";
import { eventsCache } from "./events.cache.js";
import { createCursor } from "./events.cursor.js";
import {
  toEventDetailDTO,
  toEventStatsDTO,
  toEventSummaryDTO,
  toOwnEventDetailDTO,
  type EventDetailDTO,
  type EventPageDTO,
  type EventStatsDTO,
  type EventSummaryDTO,
  type OwnEventDetailDTO,
  type PosterUploadDTO,
} from "./events.dto.js";
import {
  detectImageType,
  MAX_POSTER_BYTES,
  newPosterKey,
  newUploadKey,
  SIGNATURE_BYTES,
  typeOfUploadKey,
  UPLOAD_LINK_SECONDS,
  type PosterType,
} from "./events.poster.js";
import { eventsRepository, type EventDetailRecord } from "./events.repository.js";
import type {
  CreateEventInput,
  ListEventsQuery,
  PosterUploadInput,
  UpdateEventInput,
} from "./events.validator.js";

/** Drafts, and events that have not started yet. Each one can have 5,000 seats. */
export const MAX_OPEN_EVENTS = 100;

function fieldError(field: string, message: string): BadRequestError {
  return new BadRequestError("Validation failed", { details: [{ field, message }] });
}

function checkSaleOpensBeforeStart(event: { salesOpenAt: Date; startsAt: Date }): void {
  if (event.salesOpenAt >= event.startsAt) {
    throw fieldError("salesOpenAt", "Sales must open before the event starts");
  }
}

function alreadyPublishedError(): ConflictError {
  return new ConflictError("A published event can no longer be changed or deleted", {
    code: "EVENT_PUBLISHED",
  });
}

/** Not a "busy" error, because sending the same search again would be just as slow. */
function searchTooSlowError(): UnprocessableError {
  return new UnprocessableError(
    "This search took too long. Please try longer words or a different search.",
    { code: "SEARCH_TOO_SLOW" },
  );
}

export class EventsService {
  // ─── For everyone ──────────────────────────────────────────────────────────
  // These return JSON, because the answer usually comes straight from the cache.

  /** An EventPageDTO as JSON. */
  async listUpcoming(query: ListEventsQuery): Promise<string> {
    return eventsCache.list(query, () => this.findUpcoming(query));
  }

  /** An EventDetailDTO as JSON. Answers 404 for a draft, so nobody can tell that it exists. */
  async getPublished(id: string): Promise<string> {
    return eventsCache.event(id, () => this.findPublished(id));
  }

  private async findUpcoming(query: ListEventsQuery): Promise<EventPageDTO> {
    const rows = await eventsRepository.findUpcoming(query).catch((error: unknown) => {
      if (error instanceof QueryTooSlowError) throw searchTooSlowError();
      throw error;
    });
    const page = rows.slice(0, query.limit);
    const hasMore = rows.length > query.limit;

    return {
      events: page.map(toEventSummaryDTO),
      nextCursor: hasMore ? createCursor(page[page.length - 1]) : null,
    };
  }

  private async findPublished(id: string): Promise<EventDetailDTO> {
    const event = await eventsRepository.findPublishedById(id);
    if (!event) throw new NotFoundError("Event not found");
    return toEventDetailDTO(event);
  }

  // ─── For the event's organizer ─────────────────────────────────────────────

  async listOwn(organizerId: string): Promise<EventSummaryDTO[]> {
    const events = await eventsRepository.findByOrganizer(organizerId);
    return events.map(toEventSummaryDTO);
  }

  async getOwn(id: string, organizerId: string): Promise<OwnEventDetailDTO> {
    return toOwnEventDetailDTO(await this.findOwned(id, organizerId));
  }

  /** Seats sold and money made. Only for the organizer of the event. */
  async getStats(id: string, organizerId: string): Promise<EventStatsDTO> {
    await this.findOwned(id, organizerId);
    return toEventStatsDTO(await eventsRepository.findSalesByTier(id));
  }

  async create(organizerId: string, input: CreateEventInput): Promise<OwnEventDetailDTO> {
    checkSaleOpensBeforeStart(input);

    const { layout, ...fields } = input;
    const event = await eventsRepository.create(organizerId, fields, layout, MAX_OPEN_EVENTS);
    if (!event) {
      throw new UnprocessableError(
        `You can have at most ${MAX_OPEN_EVENTS} drafts and upcoming events. Delete a draft that you no longer need.`,
        { code: "EVENT_LIMIT" },
      );
    }
    return toOwnEventDetailDTO(event);
  }

  async update(
    id: string,
    organizerId: string,
    input: UpdateEventInput,
  ): Promise<OwnEventDetailDTO> {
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
    return toOwnEventDetailDTO(updated);
  }

  /** Only a draft, because people may have bought tickets for a published event. */
  async deleteDraft(id: string, organizerId: string): Promise<void> {
    const event = await this.findOwned(id, organizerId);
    if (!(await eventsRepository.deleteDraft(id, organizerId))) throw alreadyPublishedError();
    await this.deleteUnusedFile(event.posterPath);
  }

  /** Can also change after publishing, but not once sales are open. */
  async setWaitingRoom(
    id: string,
    organizerId: string,
    enabled: boolean,
  ): Promise<OwnEventDetailDTO> {
    await this.findOwned(id, organizerId);
    if (!(await eventsRepository.setWaitingRoom(id, organizerId, enabled))) {
      throw new ConflictError(
        "Ticket sales are open, so the waiting room can no longer be turned on or off",
        { code: "SALE_STARTED" },
      );
    }
    await eventsCache.clear(id);
    return this.getOwn(id, organizerId);
  }

  /**
   * Stops new sales, or lets them go on. Whoever is holding seats can still pay for them. People in
   * the waiting room keep their places, but nobody else is let in.
   */
  async setSalesPaused(
    id: string,
    organizerId: string,
    paused: boolean,
  ): Promise<OwnEventDetailDTO> {
    await this.findOwned(id, organizerId);
    if (!(await eventsRepository.setSalesPaused(id, organizerId, paused))) {
      throw new ConflictError("A draft has no sales to pause", { code: "EVENT_NOT_PUBLISHED" });
    }
    await eventsCache.clear(id);
    return this.getOwn(id, organizerId);
  }

  // ─── Posters ───────────────────────────────────────────────────────────────
  // A poster does not affect seats or prices, so it can change after the event is published.

  /** Step 1: gives the organizer a link to upload one image straight to file storage. */
  async startPosterUpload(
    id: string,
    organizerId: string,
    file: PosterUploadInput,
  ): Promise<PosterUploadDTO> {
    await this.findOwned(id, organizerId);
    if (!env.POSTERS_ENABLED) {
      throw new ForbiddenError("Posters cannot be uploaded here yet", { code: "POSTERS_OFF" });
    }

    const key = newUploadKey(id, file.contentType);
    return {
      uploadUrl: await objectStorage.createUploadUrl(key, file, UPLOAD_LINK_SECONDS),
      key,
      expiresInSeconds: UPLOAD_LINK_SECONDS,
      maxBytes: MAX_POSTER_BYTES,
    };
  }

  /**
   * Step 2: checks the uploaded file and makes a copy of it the event's poster.
   *
   * The upload link keeps working for a few minutes, so the uploaded file can still be swapped
   * for another one, even while we are looking at it. No link can reach the copy, so the check
   * of the copy is the one that counts.
   */
  async setPoster(id: string, organizerId: string, uploadKey: string): Promise<OwnEventDetailDTO> {
    const event = await this.findOwned(id, organizerId);

    const type = typeOfUploadKey(id, uploadKey);
    if (!type) throw fieldError("key", "This is not an upload for this event");

    // Refuses most wrong files before anything is copied
    await this.checkImage(uploadKey, type);
    const posterPath = newPosterKey(id, type);
    await objectStorage.copy(uploadKey, posterPath);
    await this.checkImage(posterPath, type);

    await eventsRepository.setPoster(id, posterPath);
    // Before the old file goes, so nobody is sent to a poster that no longer exists
    await eventsCache.clear(id);
    await this.deleteUnusedFile(uploadKey);
    await this.deleteUnusedFile(event.posterPath);
    return this.getOwn(id, organizerId);
  }

  async removePoster(id: string, organizerId: string): Promise<OwnEventDetailDTO> {
    const event = await this.findOwned(id, organizerId);
    await eventsRepository.setPoster(id, null);
    await eventsCache.clear(id);
    await this.deleteUnusedFile(event.posterPath);
    return this.getOwn(id, organizerId);
  }

  /** Judges a file by what storage really has, not by its name. Deletes it if it is refused. */
  private async checkImage(key: string, type: PosterType): Promise<void> {
    const file = await objectStorage.inspect(key, SIGNATURE_BYTES);
    if (!file) {
      throw new UnprocessableError("The poster has not been uploaded yet", {
        code: "POSTER_MISSING",
      });
    }
    if (file.size > MAX_POSTER_BYTES) {
      await this.deleteUnusedFile(key);
      throw new UnprocessableError("A poster can be at most 5 MB", { code: "POSTER_TOO_LARGE" });
    }
    if (detectImageType(file.firstBytes) !== type) {
      await this.deleteUnusedFile(key);
      throw new UnprocessableError("This file is not the kind of image it claims to be", {
        code: "POSTER_INVALID",
      });
    }
  }

  /** Nothing points at the file any more, so one that stays behind is only wasted space. */
  private async deleteUnusedFile(key: string | null): Promise<void> {
    if (key === null) return;
    try {
      await objectStorage.delete(key);
    } catch (err) {
      logger.warn({ err, key }, "Could not delete an unused file");
    }
  }

  /** Publishing twice is fine: the second time changes nothing. */
  async publish(id: string, organizerId: string): Promise<OwnEventDetailDTO> {
    const event = await this.findOwned(id, organizerId);
    if (event.status === "DRAFT") {
      if (event.startsAt <= new Date()) {
        throw fieldError("startsAt", "The event must start in the future");
      }
      await eventsRepository.publish(id, organizerId);
      await eventsCache.clear(id);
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

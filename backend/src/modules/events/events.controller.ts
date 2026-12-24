import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type {
  EventDetailDTO,
  EventPageDTO,
  EventStatsDTO,
  EventSummaryDTO,
  PosterUploadDTO,
} from "./events.dto.js";
import { eventsService } from "./events.service.js";
import type { ListEventsQuery, PosterUploadInput, SetPosterInput } from "./events.validator.js";

type EventRequest = Request<{ id: string }>;

/** Express passes rejected promises to the error middleware, so nothing is caught here. */
export class EventsController {
  /** GET /api/events */
  listUpcoming = async (_req: Request, res: Response): Promise<void> => {
    const query = res.locals.validatedQuery as ListEventsQuery;
    sendSuccess<EventPageDTO>(res, await eventsService.listUpcoming(query));
  };

  /** GET /api/events/:id */
  getPublished = async (req: EventRequest, res: Response): Promise<void> => {
    sendSuccess<EventDetailDTO>(res, await eventsService.getPublished(req.params.id));
  };

  /** GET /api/organizer/events */
  listOwn = async (req: Request, res: Response): Promise<void> => {
    sendSuccess<EventSummaryDTO[]>(res, await eventsService.listOwn(currentUser(req).id));
  };

  /** GET /api/organizer/events/:id */
  getOwn = async (req: EventRequest, res: Response): Promise<void> => {
    const event = await eventsService.getOwn(req.params.id, currentUser(req).id);
    sendSuccess<EventDetailDTO>(res, event);
  };

  /** GET /api/organizer/events/:id/stats */
  getStats = async (req: EventRequest, res: Response): Promise<void> => {
    const stats = await eventsService.getStats(req.params.id, currentUser(req).id);
    sendSuccess<EventStatsDTO>(res, stats);
  };

  /** POST /api/organizer/events */
  create = async (req: Request, res: Response): Promise<void> => {
    const event = await eventsService.create(currentUser(req).id, req.body);
    sendSuccess<EventDetailDTO>(res, event, 201);
  };

  /** PATCH /api/organizer/events/:id */
  update = async (req: EventRequest, res: Response): Promise<void> => {
    const event = await eventsService.update(req.params.id, currentUser(req).id, req.body);
    sendSuccess<EventDetailDTO>(res, event);
  };

  /** POST /api/organizer/events/:id/poster/upload */
  startPosterUpload = async (req: EventRequest, res: Response): Promise<void> => {
    const { contentType } = req.body as PosterUploadInput;
    const upload = await eventsService.startPosterUpload(
      req.params.id,
      currentUser(req).id,
      contentType,
    );
    sendSuccess<PosterUploadDTO>(res, upload, 201);
  };

  /** PUT /api/organizer/events/:id/poster */
  setPoster = async (req: EventRequest, res: Response): Promise<void> => {
    const { key } = req.body as SetPosterInput;
    const event = await eventsService.setPoster(req.params.id, currentUser(req).id, key);
    sendSuccess<EventDetailDTO>(res, event);
  };

  /** DELETE /api/organizer/events/:id/poster */
  removePoster = async (req: EventRequest, res: Response): Promise<void> => {
    const event = await eventsService.removePoster(req.params.id, currentUser(req).id);
    sendSuccess<EventDetailDTO>(res, event);
  };

  /** POST /api/organizer/events/:id/publish */
  publish = async (req: EventRequest, res: Response): Promise<void> => {
    const event = await eventsService.publish(req.params.id, currentUser(req).id);
    sendSuccess<EventDetailDTO>(res, event);
  };
}

export const eventsController = new EventsController();

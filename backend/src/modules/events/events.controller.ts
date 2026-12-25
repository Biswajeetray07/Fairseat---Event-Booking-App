import type { Request, Response } from "express";
import { sendSuccess, sendSuccessJson } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type {
  EventStatsDTO,
  EventSummaryDTO,
  OwnEventDetailDTO,
  PosterUploadDTO,
} from "./events.dto.js";
import { eventsService } from "./events.service.js";
import type {
  ListEventsQuery,
  PauseSalesInput,
  PosterUploadInput,
  SetPosterInput,
  SetWaitingRoomInput,
} from "./events.validator.js";

type EventRequest = Request<{ id: string }>;

/** Express passes rejected promises to the error middleware, so nothing is caught here. */
export class EventsController {
  /** GET /api/events */
  listUpcoming = async (_req: Request, res: Response): Promise<void> => {
    const query = res.locals.validatedQuery as ListEventsQuery;
    sendSuccessJson(res, await eventsService.listUpcoming(query));
  };

  /** GET /api/events/:id */
  getPublished = async (req: EventRequest, res: Response): Promise<void> => {
    sendSuccessJson(res, await eventsService.getPublished(req.params.id));
  };

  /** GET /api/organizer/events */
  listOwn = async (req: Request, res: Response): Promise<void> => {
    sendSuccess<EventSummaryDTO[]>(res, await eventsService.listOwn(currentUser(req).id));
  };

  /** GET /api/organizer/events/:id */
  getOwn = async (req: EventRequest, res: Response): Promise<void> => {
    const event = await eventsService.getOwn(req.params.id, currentUser(req).id);
    sendSuccess<OwnEventDetailDTO>(res, event);
  };

  /** GET /api/organizer/events/:id/stats */
  getStats = async (req: EventRequest, res: Response): Promise<void> => {
    const stats = await eventsService.getStats(req.params.id, currentUser(req).id);
    sendSuccess<EventStatsDTO>(res, stats);
  };

  /** POST /api/organizer/events */
  create = async (req: Request, res: Response): Promise<void> => {
    const event = await eventsService.create(currentUser(req).id, req.body);
    sendSuccess<OwnEventDetailDTO>(res, event, 201);
  };

  /** PATCH /api/organizer/events/:id */
  update = async (req: EventRequest, res: Response): Promise<void> => {
    const event = await eventsService.update(req.params.id, currentUser(req).id, req.body);
    sendSuccess<OwnEventDetailDTO>(res, event);
  };

  /** DELETE /api/organizer/events/:id */
  deleteDraft = async (req: EventRequest, res: Response): Promise<void> => {
    await eventsService.deleteDraft(req.params.id, currentUser(req).id);
    sendSuccess<null>(res, null);
  };

  /** PUT /api/organizer/events/:id/waiting-room */
  setWaitingRoom = async (req: EventRequest, res: Response): Promise<void> => {
    const { enabled } = req.body as SetWaitingRoomInput;
    const event = await eventsService.setWaitingRoom(req.params.id, currentUser(req).id, enabled);
    sendSuccess<OwnEventDetailDTO>(res, event);
  };

  /** PUT /api/organizer/events/:id/sales */
  setSalesPaused = async (req: EventRequest, res: Response): Promise<void> => {
    const { paused } = req.body as PauseSalesInput;
    const event = await eventsService.setSalesPaused(req.params.id, currentUser(req).id, paused);
    sendSuccess<OwnEventDetailDTO>(res, event);
  };

  /** POST /api/organizer/events/:id/poster/upload */
  startPosterUpload = async (req: EventRequest, res: Response): Promise<void> => {
    const file = req.body as PosterUploadInput;
    const upload = await eventsService.startPosterUpload(req.params.id, currentUser(req).id, file);
    sendSuccess<PosterUploadDTO>(res, upload, 201);
  };

  /** PUT /api/organizer/events/:id/poster */
  setPoster = async (req: EventRequest, res: Response): Promise<void> => {
    const { key } = req.body as SetPosterInput;
    const event = await eventsService.setPoster(req.params.id, currentUser(req).id, key);
    sendSuccess<OwnEventDetailDTO>(res, event);
  };

  /** DELETE /api/organizer/events/:id/poster */
  removePoster = async (req: EventRequest, res: Response): Promise<void> => {
    const event = await eventsService.removePoster(req.params.id, currentUser(req).id);
    sendSuccess<OwnEventDetailDTO>(res, event);
  };

  /** POST /api/organizer/events/:id/publish */
  publish = async (req: EventRequest, res: Response): Promise<void> => {
    const event = await eventsService.publish(req.params.id, currentUser(req).id);
    sendSuccess<OwnEventDetailDTO>(res, event);
  };
}

export const eventsController = new EventsController();

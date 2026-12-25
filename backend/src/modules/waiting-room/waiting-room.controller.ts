import type { Request, Response } from "express";
import { openEventStream } from "../../lib/event-stream.js";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type { WaitingRoomDTO } from "./waiting-room.dto.js";
import { waitingRoomService } from "./waiting-room.service.js";
import { waitingRoomUpdates } from "./waiting-room.updates.js";

type EventRequest = Request<{ id: string }>;

/** Express passes rejected promises to the error middleware, so nothing is caught here. */
export class WaitingRoomController {
  /** POST /api/events/:id/waiting-room */
  join = async (req: EventRequest, res: Response): Promise<void> => {
    const place = await waitingRoomService.join(currentUser(req).id, req.params.id);
    sendSuccess<WaitingRoomDTO>(res, place);
  };

  /** POST /api/events/:id/waiting-room/enter */
  enter = async (req: EventRequest, res: Response): Promise<void> => {
    const place = await waitingRoomService.enter(currentUser(req).id, req.params.id);
    sendSuccess<WaitingRoomDTO>(res, place);
  };

  /** DELETE /api/events/:id/waiting-room */
  leave = async (req: EventRequest, res: Response): Promise<void> => {
    const place = await waitingRoomService.leave(currentUser(req).id, req.params.id);
    sendSuccess<WaitingRoomDTO>(res, place);
  };

  /** GET /api/events/:id/waiting-room */
  getOwn = async (req: EventRequest, res: Response): Promise<void> => {
    const place = await waitingRoomService.getOwn(currentUser(req).id, req.params.id);
    sendSuccess<WaitingRoomDTO>(res, place);
  };

  /** GET /api/events/:id/waiting-room/stream: how the line moves. Says nothing about anyone. */
  stream = async (req: EventRequest, res: Response): Promise<void> => {
    const eventId = req.params.id;
    await waitingRoomService.findEvent(eventId);
    if (res.destroyed) return;

    const stream = openEventStream(res);
    res.on(
      "close",
      waitingRoomUpdates.subscribe(eventId, (json) => stream.sendJson("progress", json)),
    );
  };
}

export const waitingRoomController = new WaitingRoomController();

import type { Request, Response } from "express";
import { openEventStream } from "../../lib/event-stream.js";
import { sendSuccess } from "../../lib/response.js";
import type { SeatDTO } from "./seats.dto.js";
import { seatsService } from "./seats.service.js";
import { seatUpdates } from "./seats.updates.js";

type IdRequest = Request<{ id: string }>;

export class SeatsController {
  /** GET /api/events/:id/seats */
  listForEvent = async (req: IdRequest, res: Response): Promise<void> => {
    sendSuccess<SeatDTO[]>(res, await seatsService.listForEvent(req.params.id));
  };

  /** GET /api/events/:id/seats/stream: every seat once, and then each change as it happens. */
  stream = async (req: IdRequest, res: Response): Promise<void> => {
    const eventId = req.params.id;
    const missed: string[] = [];
    let handleChanges = (changesJson: string): void => {
      missed.push(changesJson);
    };

    // Listen first and read the seats second. The other way around, a change that happens in
    // between would never reach this browser.
    const stopListening = seatUpdates.subscribe(eventId, (json) => handleChanges(json));
    res.on("close", stopListening);

    const seats = await seatsService.listForEvent(eventId);
    if (res.destroyed) return;

    const stream = openEventStream(res);
    // The browser's clock can be wrong, and it needs the time to count down holds
    stream.send("snapshot", { serverTime: new Date(), seats });
    for (const json of missed) stream.sendJson("changes", json);
    handleChanges = (json) => stream.sendJson("changes", json);
  };
}

export const seatsController = new SeatsController();

import type { Request, Response } from "express";
import { openEventStream } from "../../lib/event-stream.js";
import { sendSuccess } from "../../lib/response.js";
import type { SeatChangeDTO, SeatDTO } from "./seats.dto.js";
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
    const missed: SeatChangeDTO[][] = [];
    let handleChanges = (changes: SeatChangeDTO[]): void => {
      missed.push(changes);
    };

    // Listen first and read the seats second. The other way around, a change that happens in
    // between would never reach this browser.
    const stopListening = seatUpdates.subscribe(eventId, (changes) => handleChanges(changes));
    res.on("close", stopListening);

    const seats = await seatsService.listForEvent(eventId);
    if (res.destroyed) return;

    const stream = openEventStream(res);
    // The browser's clock can be wrong, and it needs the time to count down holds
    stream.send("snapshot", { serverTime: new Date(), seats });
    for (const changes of missed) stream.send("changes", changes);
    handleChanges = (changes) => stream.send("changes", changes);
  };
}

export const seatsController = new SeatsController();

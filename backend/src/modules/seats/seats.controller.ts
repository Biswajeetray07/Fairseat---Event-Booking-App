import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import type { SeatDTO } from "./seats.dto.js";
import { seatsService } from "./seats.service.js";

export class SeatsController {
  /** GET /api/events/:id/seats */
  listForEvent = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    sendSuccess<SeatDTO[]>(res, await seatsService.listForEvent(req.params.id));
  };
}

export const seatsController = new SeatsController();

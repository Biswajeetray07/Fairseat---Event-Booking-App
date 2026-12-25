import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type { WaitlistDTO } from "./waitlist.dto.js";
import { waitlistService } from "./waitlist.service.js";

type EventRequest = Request<{ id: string }>;

export class WaitlistController {
  /** GET /api/events/:id/waitlist */
  getOwn = async (req: EventRequest, res: Response): Promise<void> => {
    const place = await waitlistService.getOwn(currentUser(req).id, req.params.id);
    sendSuccess<WaitlistDTO>(res, place);
  };

  /** POST /api/events/:id/waitlist */
  join = async (req: EventRequest, res: Response): Promise<void> => {
    const place = await waitlistService.join(currentUser(req).id, req.params.id);
    sendSuccess<WaitlistDTO>(res, place);
  };

  /** DELETE /api/events/:id/waitlist */
  leave = async (req: EventRequest, res: Response): Promise<void> => {
    const place = await waitlistService.leave(currentUser(req).id, req.params.id);
    sendSuccess<WaitlistDTO>(res, place);
  };
}

export const waitlistController = new WaitlistController();

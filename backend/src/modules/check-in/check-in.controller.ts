import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type { CheckedInTicketDTO, CheckInProgressDTO, CheckInResultDTO } from "./check-in.dto.js";
import { checkInService } from "./check-in.service.js";
import type { CheckInInput } from "./check-in.validator.js";

type EventRequest = Request<{ id: string }>;
type ScanRequest = Request<{ id: string; checkInId: string }>;

export class CheckInController {
  /** GET /api/organizer/events/:id/check-ins */
  getProgress = async (req: EventRequest, res: Response): Promise<void> => {
    const progress = await checkInService.getProgress(currentUser(req).id, req.params.id);
    sendSuccess<CheckInProgressDTO>(res, progress);
  };

  /** POST /api/organizer/events/:id/check-ins */
  checkIn = async (req: EventRequest, res: Response): Promise<void> => {
    const input = req.body as CheckInInput;
    const ticket = await checkInService.checkIn(currentUser(req).id, req.params.id, input);
    sendSuccess<CheckInResultDTO>(res, ticket, 201);
  };

  /** POST /api/organizer/events/:id/check-ins/:checkInId/group */
  checkInGroup = async (req: ScanRequest, res: Response): Promise<void> => {
    const { id, checkInId } = req.params;
    const tickets = await checkInService.checkInGroup(currentUser(req).id, id, checkInId);
    sendSuccess<CheckedInTicketDTO[]>(res, tickets);
  };

  /** DELETE /api/organizer/events/:id/check-ins/:checkInId */
  undo = async (req: ScanRequest, res: Response): Promise<void> => {
    const { id, checkInId } = req.params;
    const progress = await checkInService.undo(currentUser(req).id, id, checkInId);
    sendSuccess<CheckInProgressDTO>(res, progress);
  };
}

export const checkInController = new CheckInController();

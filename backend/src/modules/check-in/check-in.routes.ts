import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/require-role.js";
import { validate } from "../../middleware/validate.middleware.js";
import { checkInController } from "./check-in.controller.js";
import { checkInLimit } from "./check-in.rate-limits.js";
import { checkInSchema } from "./check-in.validator.js";

/** /api/organizer/events/:id/check-ins: only for the organizer of the event. */
export const checkInRouter = Router();

checkInRouter.get(
  "/:id/check-ins",
  authenticate,
  requireRole("ORGANIZER"),
  checkInController.getProgress,
);
checkInRouter.post(
  "/:id/check-ins",
  authenticate,
  requireRole("ORGANIZER"),
  checkInLimit,
  validate(checkInSchema),
  checkInController.checkIn,
);
checkInRouter.post(
  "/:id/check-ins/:checkInId/group",
  authenticate,
  requireRole("ORGANIZER"),
  checkInLimit,
  checkInController.checkInGroup,
);
checkInRouter.delete(
  "/:id/check-ins/:checkInId",
  authenticate,
  requireRole("ORGANIZER"),
  checkInLimit,
  checkInController.undo,
);

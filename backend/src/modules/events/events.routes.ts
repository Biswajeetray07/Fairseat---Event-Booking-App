import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/require-role.js";
import { validate, validateQuery } from "../../middleware/validate.middleware.js";
import { eventsController } from "./events.controller.js";
import { posterUploadLimit, saveEventLimit, searchLimit } from "./events.rate-limits.js";
import {
  createEventSchema,
  listEventsQuerySchema,
  pauseSalesSchema,
  posterUploadSchema,
  setPosterSchema,
  setWaitingRoomSchema,
  updateEventSchema,
} from "./events.validator.js";

/** /api/events: open to everyone, published events only. */
export const eventsRouter = Router();

eventsRouter.get(
  "/",
  validateQuery(listEventsQuerySchema),
  searchLimit,
  eventsController.listUpcoming,
);
eventsRouter.get("/:id", eventsController.getPublished);

/** /api/organizer/events: an organizer's own events, drafts included. */
export const organizerEventsRouter = Router();

organizerEventsRouter.use(authenticate, requireRole("ORGANIZER"));

organizerEventsRouter.get("/", eventsController.listOwn);
organizerEventsRouter.post(
  "/",
  saveEventLimit,
  validate(createEventSchema),
  eventsController.create,
);
organizerEventsRouter.get("/:id", eventsController.getOwn);
organizerEventsRouter.get("/:id/stats", eventsController.getStats);
organizerEventsRouter.patch(
  "/:id",
  saveEventLimit,
  validate(updateEventSchema),
  eventsController.update,
);
organizerEventsRouter.delete("/:id", eventsController.deleteDraft);
organizerEventsRouter.post("/:id/publish", eventsController.publish);
organizerEventsRouter.put(
  "/:id/waiting-room",
  saveEventLimit,
  validate(setWaitingRoomSchema),
  eventsController.setWaitingRoom,
);
organizerEventsRouter.put(
  "/:id/sales",
  saveEventLimit,
  validate(pauseSalesSchema),
  eventsController.setSalesPaused,
);
organizerEventsRouter.post(
  "/:id/poster/upload",
  posterUploadLimit,
  validate(posterUploadSchema),
  eventsController.startPosterUpload,
);
organizerEventsRouter.put("/:id/poster", validate(setPosterSchema), eventsController.setPoster);
organizerEventsRouter.delete("/:id/poster", eventsController.removePoster);

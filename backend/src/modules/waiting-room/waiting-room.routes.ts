import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { openStreamLimit } from "../../middleware/open-stream-limit.js";
import { waitingRoomController } from "./waiting-room.controller.js";
import { joinLimit, streamLimit } from "./waiting-room.rate-limits.js";

/**
 * /api/events/:id/waiting-room: any signed-in user, for their own place. The stream is open to
 * everyone, because a browser cannot send an access token with it.
 */
export const waitingRoomRouter = Router();

waitingRoomRouter.get("/:id/waiting-room", authenticate, waitingRoomController.getOwn);
waitingRoomRouter.get(
  "/:id/waiting-room/stream",
  streamLimit,
  openStreamLimit,
  waitingRoomController.stream,
);
waitingRoomRouter.post("/:id/waiting-room", authenticate, joinLimit, waitingRoomController.join);
waitingRoomRouter.post(
  "/:id/waiting-room/enter",
  authenticate,
  joinLimit,
  waitingRoomController.enter,
);
waitingRoomRouter.delete("/:id/waiting-room", authenticate, waitingRoomController.leave);

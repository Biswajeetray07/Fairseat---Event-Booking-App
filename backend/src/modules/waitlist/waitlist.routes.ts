import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { waitlistController } from "./waitlist.controller.js";
import { joinWaitlistLimit } from "./waitlist.rate-limits.js";

/** /api/events/:id/waitlist: any signed-in user, for their own place. */
export const waitlistRouter = Router();

waitlistRouter.get("/:id/waitlist", authenticate, waitlistController.getOwn);
waitlistRouter.post("/:id/waitlist", authenticate, joinWaitlistLimit, waitlistController.join);
waitlistRouter.delete("/:id/waitlist", authenticate, waitlistController.leave);

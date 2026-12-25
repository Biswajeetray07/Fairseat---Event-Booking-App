import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { devicesController } from "./devices.controller.js";
import { signOutDeviceLimit } from "./devices.rate-limits.js";

/**
 * /api/auth/devices. It has to be below /api/auth, because browsers only send the refresh
 * cookie there, and that cookie tells which device is asking.
 */
export const devicesRouter = Router();

devicesRouter.get("/", authenticate, devicesController.list);
devicesRouter.delete("/", authenticate, signOutDeviceLimit, devicesController.signOutOthers);
devicesRouter.delete("/:id", authenticate, signOutDeviceLimit, devicesController.signOut);

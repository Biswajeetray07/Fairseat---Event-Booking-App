import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type { DeviceDTO } from "./devices.dto.js";
import { devicesService } from "./devices.service.js";

function refreshTokenOf(req: Pick<Request, "cookies">): string | undefined {
  const token: unknown = req.cookies?.refreshToken;
  return typeof token === "string" ? token : undefined;
}

export class DevicesController {
  /** GET /api/auth/devices */
  list = async (req: Request, res: Response): Promise<void> => {
    const devices = await devicesService.list(currentUser(req).id, refreshTokenOf(req));
    sendSuccess<DeviceDTO[]>(res, devices);
  };

  /** DELETE /api/auth/devices/:id. Answers with the devices that are left. */
  signOut = async (req: Request<{ id: string }>, res: Response): Promise<void> => {
    const { id } = currentUser(req);
    const devices = await devicesService.signOut(id, req.params.id, refreshTokenOf(req));
    sendSuccess<DeviceDTO[]>(res, devices);
  };

  /** DELETE /api/auth/devices */
  signOutOthers = async (req: Request, res: Response): Promise<void> => {
    const devices = await devicesService.signOutOthers(currentUser(req).id, refreshTokenOf(req));
    sendSuccess<DeviceDTO[]>(res, devices);
  };
}

export const devicesController = new DevicesController();

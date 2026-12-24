import type { Request, Response } from "express";
import { UnauthorizedError } from "../../errors/app.error.js";
import { sendSuccess } from "../../lib/response.js";
import { toCurrentUserDTO, type CurrentUserDTO } from "./user.dto.js";

export class UserController {
  /** GET /api/users/me. The authenticate middleware has just loaded the user. */
  getCurrentUser = (req: Request, res: Response): void => {
    if (!req.user) throw new UnauthorizedError("User is not authenticated");
    sendSuccess<CurrentUserDTO>(res, toCurrentUserDTO(req.user));
  };
}

export const userController = new UserController();

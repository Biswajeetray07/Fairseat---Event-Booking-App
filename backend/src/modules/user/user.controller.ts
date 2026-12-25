import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import { toCurrentUserDTO, type CurrentUserDTO } from "./user.dto.js";
import { userService } from "./user.service.js";
import type { UpdateProfileInput } from "./user.validator.js";

export class UserController {
  /** GET /api/users/me. The authenticate middleware has just loaded the user. */
  getCurrentUser = (req: Request, res: Response): void => {
    sendSuccess<CurrentUserDTO>(res, toCurrentUserDTO(currentUser(req)));
  };

  /** PATCH /api/users/me */
  updateProfile = async (req: Request, res: Response): Promise<void> => {
    const input = req.body as UpdateProfileInput;
    const user = await userService.updateProfile(currentUser(req).id, input);
    sendSuccess<CurrentUserDTO>(res, user);
  };

  /** POST /api/users/me/organizer */
  becomeOrganizer = async (req: Request, res: Response): Promise<void> => {
    sendSuccess<CurrentUserDTO>(res, await userService.becomeOrganizer(currentUser(req).id));
  };
}

export const userController = new UserController();

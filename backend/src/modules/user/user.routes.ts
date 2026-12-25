import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.middleware.js";
import { userController } from "./user.controller.js";
import { updateAccountLimit } from "./user.rate-limits.js";
import { updateProfileSchema } from "./user.validator.js";

/** /api/users/me: always the account of the person who is asking. */
export const userRouter = Router();

userRouter.get("/me", authenticate, userController.getCurrentUser);
userRouter.patch(
  "/me",
  authenticate,
  updateAccountLimit,
  validate(updateProfileSchema),
  userController.updateProfile,
);
userRouter.post("/me/organizer", authenticate, updateAccountLimit, userController.becomeOrganizer);

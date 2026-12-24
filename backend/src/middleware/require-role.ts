import type { RequestHandler } from "express";
import { ForbiddenError } from "../errors/app.error.js";
import type { Role } from "../generated/prisma/client.js";
import { currentUser } from "./authenticate.js";

/** Lets only this role through. Must come after authenticate. */
export function requireRole(role: Role): RequestHandler {
  return (req, _res, next) => {
    if (currentUser(req).role !== role) {
      throw new ForbiddenError(`Only ${role.toLowerCase()} accounts can do this`);
    }
    next();
  };
}

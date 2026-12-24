import type { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../errors/app.error.js";
import { verifyAccessToken } from "../lib/jwt.js";
import { userRepository } from "../modules/user/user.repository.js";

/** Requires a valid "Authorization: Bearer <access token>" header and sets req.user. */
export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { userId, tv } = readAccessToken(req);

    const found = await userRepository.findById(userId);
    if (!found) throw new UnauthorizedError("User no longer exists");

    const { tokenVersion, ...user } = found;
    if (tv !== tokenVersion) throw new UnauthorizedError("Access token has been revoked");

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

/** The signed-in user. Only works on routes that use authenticate. */
export function currentUser(req: Pick<Request, "user">) {
  if (!req.user) throw new UnauthorizedError("User is not authenticated");
  return req.user;
}

function readAccessToken(req: Request) {
  const [scheme, token] = req.headers.authorization?.split(" ") ?? [];
  if (scheme !== "Bearer" || !token) throw new UnauthorizedError("Access token is required");

  try {
    return verifyAccessToken(token);
  } catch {
    throw new UnauthorizedError("Invalid or expired access token");
  }
}

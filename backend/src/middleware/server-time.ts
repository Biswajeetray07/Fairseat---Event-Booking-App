import type { NextFunction, Request, Response } from "express";
import { SERVER_TIME_HEADER } from "../config/cors.js";

/** The clock of a visitor's device can be wrong, so the web app counts down with ours. */
export function serverTime(_req: Request, res: Response, next: NextFunction): void {
  res.set(SERVER_TIME_HEADER, String(Date.now()));
  next();
}

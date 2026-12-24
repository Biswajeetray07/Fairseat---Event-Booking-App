import type { Response } from "express";

/** Every successful response has the same shape: { success: true, data }. */
export function sendSuccess<T>(res: Response, data: T, status = 200): void {
  res.status(status).json({ success: true, data });
}

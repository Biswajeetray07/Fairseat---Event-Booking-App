import type { Response } from "express";

/** Every successful response has the same shape: { success: true, data }. */
export function sendSuccess<T>(res: Response, data: T, status = 200): void {
  res.status(status).json({ success: true, data });
}

/** For data that is JSON already, such as a saved answer. Reading it first would be wasted work. */
export function sendSuccessJson(res: Response, json: string): void {
  res.status(200).type("json").send(`{"success":true,"data":${json}}`);
}

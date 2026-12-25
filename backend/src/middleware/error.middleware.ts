import type { NextFunction, Request, Response } from "express";
import { AppError, ServiceUnavailableError } from "../errors/app.error.js";

/** Prisma error codes that mean "the database cannot answer right now, try again". */
const DATABASE_BUSY_CODES = new Set([
  "P1001", // cannot reach the database
  "P1002", // the database timed out
  "P1008", // an operation timed out
  "P1017", // the connection was closed
  "P2024", // no free connection in the pool
  "P2028", // a transaction could not start or finish in time
  "P2034", // a transaction was stopped because it clashed with another one
  "P2037", // PostgreSQL has no connections left
]);

/** The same, but from the connection pool below Prisma, which has no codes. */
const DATABASE_BUSY_MESSAGES = new Set([
  "timeout exceeded when trying to connect", // no connection became free in time
  "Connection terminated due to connection timeout", // a new one could not be opened in time
]);

/** Every failed response has the same shape: { success: false, error: {...} }. */
export function errorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  // Part of the response is already sent, so let Express close the connection
  if (res.headersSent) {
    next(err);
    return;
  }

  const error = toAppError(err);
  if (error.statusCode >= 500) req.log.error({ err }, "Request failed");
  if (error.retryAfterSeconds !== undefined) {
    res.set("Retry-After", String(error.retryAfterSeconds));
  }

  // Undefined fields are left out of the JSON
  res.status(error.statusCode).json({
    success: false,
    error: {
      message: error.message,
      statusCode: error.statusCode,
      code: error.code,
      details: error.details,
    },
  });
}

function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;

  const { status, code, errorCode, message } = (err ?? {}) as Record<string, unknown>;

  if (
    DATABASE_BUSY_CODES.has(String(code ?? errorCode)) ||
    DATABASE_BUSY_MESSAGES.has(String(message))
  ) {
    return new ServiceUnavailableError();
  }

  // Express throws these for broken JSON, a body that is too large, and similar
  if (typeof status === "number" && status >= 400 && status < 500) {
    return new AppError("The request could not be read", status);
  }

  // The real error is only logged, because its message may contain private details
  return new AppError("Something went wrong on our side", 500);
}

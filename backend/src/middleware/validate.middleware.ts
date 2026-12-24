import type { RequestHandler } from "express";
import type { z } from "zod";
import { BadRequestError } from "../errors/app.error.js";

/**
 * Checks the request body and replaces it with the cleaned values. They are also kept in
 * res.locals.validatedBody, which tells later middleware that the values have been checked.
 */
export function validate(schema: z.ZodType): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(validationError(result.error));
      return;
    }

    req.body = result.data;
    res.locals.validatedBody = result.data;
    next();
  };
}

/** Checks the query string. Read the result from res.locals, because req.query is read-only. */
export function validateQuery(schema: z.ZodType): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      next(validationError(result.error));
      return;
    }

    res.locals.validatedQuery = result.data;
    next();
  };
}

function validationError(error: z.ZodError): BadRequestError {
  const details = error.issues.map((issue) => ({
    field: issue.path.join("."),
    message: issue.message,
  }));
  return new BadRequestError("Validation failed", { details });
}

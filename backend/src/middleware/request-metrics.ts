import type { NextFunction, Request, Response } from "express";
import { httpRequestDuration } from "../lib/metrics.js";

export function requestMetrics(req: Request, res: Response, next: NextFunction): void {
  const stopTimer = httpRequestDuration.startTimer();
  res.on("finish", () => {
    stopTimer({ method: req.method, route: routeLabel(req), status: res.statusCode });
  });
  next();
}

/** Uses the route pattern, not the real URL, so IDs do not create endless labels. */
function routeLabel(req: Request): string {
  const route = req.route as { path: string } | undefined;
  if (!route) return "unmatched";
  return route.path === "/" ? req.baseUrl : `${req.baseUrl}${route.path}`;
}

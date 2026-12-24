import { Router } from "express";
import { registry } from "../../lib/metrics.js";

export const metricsRouter = Router();

metricsRouter.get("/", async (_req, res) => {
  res.set("Content-Type", registry.contentType).send(await registry.metrics());
});

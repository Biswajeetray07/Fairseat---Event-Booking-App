import { Router } from "express";
import { showHealth } from "./health.controller.js";

export const healthRouter = Router();

healthRouter.get("/", showHealth);

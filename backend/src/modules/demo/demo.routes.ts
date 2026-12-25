import { Router } from "express";
import { demoController } from "./demo.controller.js";
import { startLimit, watchLimit } from "./demo.rate-limits.js";

/** /api/demo: the public "Start the rush" page. Nobody needs an account for it. */
export const demoRouter = Router();

demoRouter.get("/rush", watchLimit, demoController.getLatest);
demoRouter.post("/rush", startLimit, demoController.start);

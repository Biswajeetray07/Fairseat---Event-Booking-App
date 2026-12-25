import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import type { DemoDTO } from "./demo.dto.js";
import { demoService } from "./demo.service.js";

export class DemoController {
  /** GET /api/demo/rush: the latest run and its numbers. */
  getLatest = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess<DemoDTO>(res, await demoService.getLatest());
  };

  /** POST /api/demo/rush: answers at once, while the run goes on. */
  start = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess<DemoDTO>(res, await demoService.start(), 202);
  };
}

export const demoController = new DemoController();

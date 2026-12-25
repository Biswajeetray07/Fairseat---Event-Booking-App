import { randomUUID } from "node:crypto";
import { TooManyRequestsError } from "../../errors/app.error.js";
import { logger } from "../../lib/logger.js";
import { repeat } from "../../lib/repeat.js";
import { shareInProgress } from "../../lib/share-in-progress.js";
import { eventsService } from "../events/events.service.js";
import { DEMO_BOTS, DEMO_BUYERS, DEMO_SEATS, RUN_LIMIT_SECONDS } from "./demo.constants.js";
import { toDemoDTO, type DemoDTO, type DemoStats } from "./demo.dto.js";
import { demoRepository } from "./demo.repository.js";
import { newStats, RushSimulation } from "./demo.simulation.js";

const SAVE_INTERVAL_MS = 1000;
const HOUR = 60 * 60 * 1000;

export class DemoService {
  private readonly shutdown = new AbortController();
  // Everyone who is watching asks once a second
  private readonly findRun = shareInProgress(() => demoRepository.findRun());

  async getLatest(): Promise<DemoDTO> {
    return toDemoDTO(await this.findRun("latest"));
  }

  /** Starts a run, or shows the one that is running already. It does not wait until it is over. */
  async start(): Promise<DemoDTO> {
    const runId = randomUUID();
    const stats = newStats();
    const isStarted = await demoRepository.claimRun(runId, stats);
    if (isStarted) {
      this.run(runId, stats).catch((err: unknown) => {
        logger.error({ err, runId }, "The rush demo failed");
      });
    }

    const demo = toDemoDTO(await demoRepository.findRun());
    if (!isStarted && !demo.run?.isRunning) {
      const waitMs = (demo.nextStartAt?.getTime() ?? 0) - demo.serverTime.getTime();
      throw new TooManyRequestsError(waitMs / 1000, "The next rush can start in a moment", {
        code: "DEMO_COOLDOWN",
      });
    }
    return demo;
  }

  /** For when the server shuts down. */
  stop(): void {
    this.shutdown.abort();
  }

  private async run(runId: string, stats: DemoStats): Promise<void> {
    const timeLimit = AbortSignal.timeout(RUN_LIMIT_SECONDS * 1000);
    const signal = AbortSignal.any([this.shutdown.signal, timeLimit]);
    let stopSaving: (() => Promise<void>) | undefined;

    try {
      const cast = await this.prepare();
      await demoRepository.saveRun(runId, stats, { eventId: cast.eventId });
      // Kept in the database, so visitors see the numbers whichever server they ask
      stopSaving = repeat("rush demo numbers", SAVE_INTERVAL_MS, () =>
        demoRepository.saveRun(runId, stats),
      );
      await new RushSimulation(cast, stats, signal).run();
      Object.assign(stats, await demoRepository.checkResult(cast.eventId, cast.botIds));
    } catch (error) {
      stats.phase = "STOPPED";
      throw error;
    } finally {
      await stopSaving?.();
      await demoRepository.saveRun(runId, stats, { finishedAt: new Date() });
    }
    logger.info({ runId, ...stats }, "The rush demo is over");
  }

  private async prepare() {
    await demoRepository.deleteEvents();
    const organizerId = await demoRepository.findOrCreateOrganizer();
    const people = await demoRepository.findOrCreatePeople(DEMO_BUYERS + DEMO_BOTS);

    const { id: eventId } = await eventsService.create(organizerId, {
      title: "The Rush",
      category: "CONCERT",
      venue: "Demo Hall",
      city: "Nowhere",
      startsAt: new Date(Date.now() + 24 * HOUR),
      // Close enough for the waiting room to be open. The sale opens once everyone has joined.
      salesOpenAt: new Date(Date.now() + HOUR / 2),
      layout: {
        priceTiers: [{ name: "Standard", price: 150_000 }],
        sections: [{ name: "Main", tier: "Standard", rows: 10, seatsPerRow: DEMO_SEATS / 10 }],
      },
    });
    await demoRepository.markAsDemo(eventId);
    await eventsService.publish(eventId, organizerId);

    return {
      eventId,
      seatCount: DEMO_SEATS,
      botIds: people.slice(0, DEMO_BOTS),
      buyerIds: people.slice(DEMO_BOTS),
    };
  }
}

export const demoService = new DemoService();

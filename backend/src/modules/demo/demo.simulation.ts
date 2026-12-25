import { setTimeout as sleep } from "node:timers/promises";
import { AppError } from "../../errors/app.error.js";
import { createLimit } from "../../lib/limit.js";
import { logger } from "../../lib/logger.js";
import type { BookingDTO } from "../bookings/bookings.dto.js";
import { bookingsService } from "../bookings/bookings.service.js";
import { paymentsService } from "../payments/payments.service.js";
import { waitingRoomRepository } from "../waiting-room/waiting-room.repository.js";
import { waitingRoomService } from "../waiting-room/waiting-room.service.js";
import { BOT_TRIES, DEMO_CONNECTIONS, GIVE_BACK_SHARE } from "./demo.constants.js";
import type { DemoStats } from "./demo.dto.js";
import { demoRepository } from "./demo.repository.js";

const CHECK_INTERVAL_MS = 300;
const MAX_HOLD_TRIES = 5;
/** Everyone wants one of the best seats that are left, so many ask for the same ones. */
const WANTED_SEATS = 20;

export function newStats(): DemoStats {
  return {
    phase: "PREPARING",
    joined: 0,
    letIn: 0,
    seatsSold: 0,
    seatTaken: 0,
    seatsGivenBack: 0,
    botRequests: 0,
    botRefused: 0,
    holdP95Ms: null,
    botPlaces: null,
    doubleBookings: null,
  };
}

/** Looking at the seats, or typing in a card number. */
const think = () => sleep(500 + Math.random() * 2_000);

interface Cast {
  eventId: string;
  seatCount: number;
  buyerIds: string[];
  botIds: string[];
}

/**
 * One sale with simulated people. They run inside this server and do not send real requests, but
 * from there on everything is the same code as for a real buyer: the waiting room, its leader,
 * the locks on the seats, and what happens after a payment.
 */
export class RushSimulation {
  /** For all database work together, so a run cannot use up every connection. */
  private readonly limit = createLimit(DEMO_CONNECTIONS);
  private readonly holdTimes: number[] = [];
  private freeSeats: number[] = [];

  constructor(
    private readonly cast: Cast,
    private readonly stats: DemoStats,
    private readonly signal: AbortSignal,
  ) {}

  async run(): Promise<void> {
    this.stats.phase = "JOINING";
    await this.joinAll();

    const salesOpenAt = await demoRepository.openSales(this.cast.eventId);
    this.stats.phase = "SELLING";
    // The database's clock can be ahead of ours, and holding seats goes by ours
    await sleep(Math.max(0, salesOpenAt.getTime() - Date.now()) + 500);
    await this.letBotsPush();
    await this.sell();

    this.stats.phase = this.isSoldOut() ? "SOLD_OUT" : "STOPPED";
  }

  private isSoldOut(): boolean {
    return this.stats.seatsSold >= this.cast.seatCount;
  }

  private async joinAll(): Promise<void> {
    const { eventId, buyerIds, botIds } = this.cast;
    // The service refuses this event, because no real person should join it
    const join = (userId: string) => this.limit(() => waitingRoomRepository.join(eventId, userId));

    await Promise.all([
      ...buyerIds.map(async (id) => {
        await join(id);
        this.stats.joined += 1;
      }),
      ...botIds.map(async (id) => {
        await Promise.all(
          Array.from({ length: BOT_TRIES }, async () => {
            this.stats.botRequests += 1;
            await join(id);
          }),
        );
        this.stats.joined += 1;
      }),
    ]);
  }

  /** Bots ask for the best seat without waiting for their turn. */
  private async letBotsPush(): Promise<void> {
    const { eventId, botIds } = this.cast;
    const [bestSeat] = await demoRepository.findFreeSeats(eventId);

    await Promise.all(
      botIds.flatMap((id) =>
        Array.from({ length: BOT_TRIES }, async () => {
          this.stats.botRequests += 1;
          try {
            await this.limit(() => bookingsService.holdSeats(id, eventId, [bestSeat]));
          } catch (error) {
            if (!(error instanceof AppError) || error.code !== "NOT_YOUR_TURN") throw error;
            this.stats.botRefused += 1;
          }
        }),
      ),
    );
  }

  /** Sends everyone in as soon as the waiting room calls them, until all seats are paid for. */
  private async sell(): Promise<void> {
    const { eventId } = this.cast;
    const called = new Set<string>();
    const visits: Promise<void>[] = [];

    while (!this.signal.aborted && !this.isSoldOut()) {
      this.freeSeats = await demoRepository.findFreeSeats(eventId);
      for (const userId of await demoRepository.findInvited(eventId)) {
        if (called.has(userId)) continue;
        called.add(userId);
        visits.push(
          this.visit(userId).catch((err: unknown) => {
            logger.warn({ err }, "A simulated buyer ran into an error");
          }),
        );
      }
      await sleep(CHECK_INTERVAL_MS);
    }
    await Promise.all(visits);
  }

  private async visit(userId: string): Promise<void> {
    const { eventId } = this.cast;
    await this.limit(() => waitingRoomService.enter(userId, eventId));
    this.stats.letIn += 1;
    await think();

    const booking = await this.holdSeats(userId);
    if (!booking) {
      await this.leave(userId);
      return;
    }
    await think();

    if (Math.random() < GIVE_BACK_SHARE) {
      await this.limit(() => bookingsService.cancel(booking.id, userId));
      this.stats.seatsGivenBack += booking.seats.length;
      await this.leave(userId);
      return;
    }
    await this.pay(booking);
    this.stats.seatsSold += booking.seats.length;
  }

  private async holdSeats(userId: string): Promise<BookingDTO | null> {
    const seatCount = Math.random() < 0.5 ? 1 : 2;

    for (let attempt = 0; attempt < MAX_HOLD_TRIES && !this.signal.aborted; attempt += 1) {
      const start = Math.floor(Math.random() * Math.min(this.freeSeats.length, WANTED_SEATS));
      const seatIds = this.freeSeats.slice(start, start + seatCount);
      if (seatIds.length === 0) return null;

      try {
        const booking = await this.limit(async () => {
          const startedAt = performance.now();
          const held = await bookingsService.holdSeats(userId, this.cast.eventId, seatIds);
          this.addHoldTime(performance.now() - startedAt);
          return held;
        });
        this.freeSeats = this.freeSeats.filter((id) => !seatIds.includes(id));
        return booking;
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== "SEAT_TAKEN") throw error;
        this.stats.seatTaken += 1;
        await think();
      }
    }
    return null;
  }

  private async pay({ id, total, currency }: BookingDTO): Promise<void> {
    await this.limit(async () => {
      const paymentId = await demoRepository.createPayment(id, total, currency);
      await paymentsService.handlePaid({
        paymentId,
        providerPaymentId: `demo_${paymentId}`,
        amount: total,
        currency,
      });
    });
  }

  private async leave(userId: string): Promise<void> {
    await this.limit(() => waitingRoomRepository.leave(this.cast.eventId, userId));
  }

  private addHoldTime(milliseconds: number): void {
    this.holdTimes.push(milliseconds);
    const sorted = [...this.holdTimes].sort((a, b) => a - b);
    this.stats.holdP95Ms = Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1]);
  }
}

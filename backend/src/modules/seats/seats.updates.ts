import { logger } from "../../lib/logger.js";
import { toSeatChangeDTO, type SeatChangeDTO } from "./seats.dto.js";
import { seatsRepository } from "./seats.repository.js";

type Listener = (changes: SeatChangeDTO[]) => void;

/**
 * Tells everyone who is watching an event which seats have changed.
 *
 * This only reaches browsers connected to this server. With several servers, the messages
 * will have to travel through Redis.
 */
export class SeatUpdates {
  private readonly listeners = new Map<string, Set<Listener>>();

  /** Returns a function that stops listening. */
  subscribe(eventId: string, listener: Listener): () => void {
    const eventListeners = this.listeners.get(eventId) ?? new Set<Listener>();
    this.listeners.set(eventId, eventListeners.add(listener));

    return () => {
      eventListeners.delete(listener);
      if (eventListeners.size === 0 && this.listeners.get(eventId) === eventListeners) {
        this.listeners.delete(eventId);
      }
    };
  }

  /**
   * Call this after the transaction has been saved, never inside it. It does not wait and
   * cannot fail, because a booking must not depend on the seat map.
   */
  publish(eventId: string, seatIds: number[]): void {
    if (seatIds.length === 0 || !this.listeners.has(eventId)) return;

    this.send(eventId, seatIds).catch((err: unknown) => {
      logger.error({ err, eventId }, "Could not send a seat update");
    });
  }

  private async send(eventId: string, seatIds: number[]): Promise<void> {
    const seats = await seatsRepository.findStates(seatIds);
    const now = new Date();
    const changes = seats.map((seat) => toSeatChangeDTO(seat, now));
    for (const listener of this.listeners.get(eventId) ?? []) listener(changes);
  }
}

export const seatUpdates = new SeatUpdates();

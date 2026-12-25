import { logger } from "../../lib/logger.js";
import { pubSub, type PubSubService } from "../../service/pubsub/pubsub.service.js";
import { toSeatChangeDTO, type SeatChangeDTO } from "./seats.dto.js";
import { seatsRepository } from "./seats.repository.js";

const CHANNEL = "seat-updates";

/** Gets a list of seat changes as JSON, made once however many browsers are watching. */
type Listener = (changesJson: string) => void;

interface SeatMessage {
  eventId: string;
  changes: SeatChangeDTO[];
}

/**
 * Tells everyone who is watching an event which seats have changed. Each server knows only its
 * own browsers, so every change also goes to the other servers through Redis.
 */
export class SeatUpdates {
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(private readonly servers: PubSubService) {
    servers.subscribe(CHANNEL, {
      onMessage: (message) => {
        // Only our own servers send on this channel
        const { eventId, changes } = message as SeatMessage;
        this.tellBrowsers(eventId, changes);
      },
      onConnected: () => void this.catchUp(),
    });
  }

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
    if (seatIds.length === 0) return;
    // We cannot know if someone is watching on another server
    if (!this.servers.isEnabled && !this.listeners.has(eventId)) return;

    this.send(eventId, seatIds).catch((err: unknown) => {
      logger.error({ err, eventId }, "Could not send a seat update");
    });
  }

  private async send(eventId: string, seatIds: number[]): Promise<void> {
    const seats = await seatsRepository.findStates(seatIds);
    const now = new Date();
    const message: SeatMessage = {
      eventId,
      changes: seats.map((seat) => toSeatChangeDTO(seat, now)),
    };
    // Our own browsers first, so they never have to wait for Redis
    this.tellBrowsers(eventId, message.changes);
    await this.servers.publish(CHANNEL, message);
  }

  private tellBrowsers(eventId: string, changes: SeatChangeDTO[]): void {
    const eventListeners = this.listeners.get(eventId);
    if (!eventListeners) return;

    const changesJson = JSON.stringify(changes);
    for (const listener of eventListeners) listener(changesJson);
  }

  /**
   * While we were not connected, we missed the changes made on other servers. This sends every
   * seat of the events being watched. Browsers skip the ones they already have.
   */
  private async catchUp(): Promise<void> {
    for (const eventId of [...this.listeners.keys()]) {
      try {
        const seats = await seatsRepository.findByEvent(eventId);
        const now = new Date();
        this.tellBrowsers(
          eventId,
          seats.map((seat) => toSeatChangeDTO(seat, now)),
        );
      } catch (err) {
        logger.error({ err, eventId }, "Could not catch up on missed seat updates");
      }
    }
  }
}

export const seatUpdates = new SeatUpdates(pubSub);

import { repeat } from "../../lib/repeat.js";
import { CHECK_INTERVAL_MS } from "./waiting-room.constants.js";
import { toProgressDTO } from "./waiting-room.dto.js";
import { waitingRoomRepository } from "./waiting-room.repository.js";

/** Gets a WaitingRoomProgressDTO as JSON. */
type Listener = (progressJson: string) => void;

interface WatchedRoom {
  listeners: Set<Listener>;
  latestJson: string | null;
  stop: () => Promise<void>;
}

/**
 * Tells everyone in a waiting room how the line moves. While somebody is watching, the server
 * asks the database once a second, however many people are waiting. Every server does this for
 * its own browsers, so unlike the seat map it needs no messages between servers.
 */
export class WaitingRoomUpdates {
  private readonly rooms = new Map<string, WatchedRoom>();

  /** Sends the latest news now and then every change. Returns a function that stops it. */
  subscribe(eventId: string, listener: Listener): () => void {
    const room = this.rooms.get(eventId) ?? this.watch(eventId);
    room.listeners.add(listener);
    if (room.latestJson !== null) listener(room.latestJson);

    return () => {
      room.listeners.delete(listener);
      if (room.listeners.size > 0 || this.rooms.get(eventId) !== room) return;
      void room.stop();
      this.rooms.delete(eventId);
    };
  }

  private watch(eventId: string): WatchedRoom {
    const room: WatchedRoom = {
      listeners: new Set(),
      latestJson: null,
      stop: () => Promise.resolve(),
    };
    this.rooms.set(eventId, room);

    room.stop = repeat("waiting room news", CHECK_INTERVAL_MS, async () => {
      const progress = toProgressDTO(await waitingRoomRepository.findProgress(eventId));
      const json = JSON.stringify(progress);
      if (json === room.latestJson) return;

      room.latestJson = json;
      for (const listener of room.listeners) listener(json);
    });
    return room;
  }
}

export const waitingRoomUpdates = new WaitingRoomUpdates();

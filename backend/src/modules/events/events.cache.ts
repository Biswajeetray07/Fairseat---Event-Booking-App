import { cache } from "../../service/cache/cache.service.js";
import { createCursor } from "./events.cursor.js";
import type { ListEventsQuery } from "./events.validator.js";

// Which public answers about events are kept, and when they are cleared. Free seats are not
// here on purpose: the seat map always comes from the database.

const LISTS = "event-lists";
const eventGroup = (id: string) => `event:${id}`;

/** The same for every search that has the same results, so "  Mumbai " finds "mumbai". */
function listName({ q = "", category, before, cursor, limit }: ListEventsQuery): string {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
  return JSON.stringify([words, category, before, cursor && createCursor(cursor), limit]);
}

export const eventsCache = {
  list(query: ListEventsQuery, create: () => Promise<unknown>): Promise<string> {
    return cache.getOrCreate(LISTS, listName(query), create);
  },

  event(id: string, create: () => Promise<unknown>): Promise<string> {
    return cache.getOrCreate(eventGroup(id), "detail", create);
  },

  /** Call this after a change to an event that everyone can see. */
  async clear(id: string): Promise<void> {
    await Promise.all([cache.clear(LISTS), cache.clear(eventGroup(id))]);
  },
};

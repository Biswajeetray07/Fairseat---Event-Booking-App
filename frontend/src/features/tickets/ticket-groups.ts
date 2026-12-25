import type { Ticket } from "./tickets.types";

/** We do not know how long an event lasts. Until then, its tickets stay at the top of the page. */
const PAST_AFTER_MS = 12 * 60 * 60 * 1000;

/** Puts the tickets of one event together. They arrive sorted by event already. */
export function groupByEvent(tickets: Ticket[]): Ticket[][] {
  const groups: Ticket[][] = [];
  for (const ticket of tickets) {
    const group = groups.at(-1);
    if (group?.[0].event.id === ticket.event.id) group.push(ticket);
    else groups.push([ticket]);
  }
  return groups;
}

interface TicketGroups {
  /** The soonest event first. */
  upcoming: Ticket[][];
  /** The latest event first. */
  past: Ticket[][];
}

export function splitTickets(tickets: Ticket[], now: number): TicketGroups {
  const isPast = ([{ event }]: Ticket[]) => Date.parse(event.startsAt) + PAST_AFTER_MS <= now;
  const groups = groupByEvent(tickets);
  return {
    upcoming: groups.filter((group) => !isPast(group)),
    past: groups.filter(isPast).reverse(),
  };
}

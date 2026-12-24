import { ApiError } from "../../lib/api";

export interface HoldProblem {
  message: string;
  /** Set when the visitor already holds seats for the event: the booking that has them. */
  bookingId?: string;
  /** The seats that someone else got first. */
  takenSeatIds: number[];
}

/** Explains why seats could not be held, in words that say what to do next. */
export function describeHoldProblem(error: unknown): HoldProblem {
  const problem: HoldProblem = {
    message: error instanceof Error ? error.message : "Something went wrong. Please try again.",
    takenSeatIds: [],
  };
  if (!(error instanceof ApiError)) return problem;

  const details = (
    typeof error.details === "object" && error.details !== null ? error.details : {}
  ) as Record<string, unknown>;

  if (error.code === "SEAT_TAKEN") {
    problem.message =
      "Someone else got there first. The seats that are gone are marked on the map.";
    if (Array.isArray(details.seatIds)) {
      problem.takenSeatIds = details.seatIds.filter((id) => typeof id === "number");
    }
  }
  if (error.code === "ACTIVE_HOLD_EXISTS") {
    problem.message =
      "You are already holding seats for this event. Pay for them or release them first.";
    if (typeof details.bookingId === "string") problem.bookingId = details.bookingId;
  }
  if (error.code === "TICKET_LIMIT" && typeof details.alreadyBought === "number") {
    const { ticketLimit, alreadyBought } = details;
    if (alreadyBought > 0) {
      problem.message = `One person can have ${String(ticketLimit)} tickets for this event, and you already have ${alreadyBought}.`;
    }
  }
  return problem;
}

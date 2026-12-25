import { AppError, ConflictError } from "../../errors/app.error.js";

interface SeatRequest {
  userId: string;
  eventId: string;
  seatIds: number[];
}

/** Who has each seat. Seats that are free are left out. */
export type SeatHolders = ReadonlyMap<number, string>;

/** What the people waiting for a turn need to know when it ends. */
interface TurnResult {
  holders: SeatHolders;
  /** Set when the turn failed for a reason that has nothing to do with this buyer. */
  failure?: unknown;
}

export function assertNoneTaken(takenSeatIds: number[]): void {
  if (takenSeatIds.length === 0) return;
  throw new ConflictError("At least one of these seats is already taken", {
    code: "SEAT_TAKEN",
    details: { seatIds: takenSeatIds },
  });
}

function assertNoneHeldByOthers({ userId, seatIds }: SeatRequest, holders: SeatHolders): void {
  assertNoneTaken(seatIds.filter((id) => (holders.get(id) ?? userId) !== userId));
}

/**
 * Lets one request at a time try for a seat. Everyone else who wants it waits for the result, so
 * in a rush one look at the database can turn all of them away.
 *
 * This only saves work. Every API server has its own turns, so two servers can still try for the
 * same seat at once. The locks in PostgreSQL decide who gets it.
 */
export class SeatTurns {
  private readonly running = new Map<string, Promise<TurnResult>>();

  constructor(
    private readonly findHolders: (eventId: string, seatIds: number[]) => Promise<SeatHolders>,
  ) {}

  /** Calls `attempt` once it is this request's turn, unless someone else has one of the seats. */
  async run<T>(request: SeatRequest, attempt: () => Promise<T>): Promise<T> {
    // Keeps wrong seat IDs in one event from holding up another event
    const keys = request.seatIds.map((id) => `${request.eventId}:${id}`);

    let turn = this.findRunning(keys);
    while (turn) {
      const { holders, failure } = await turn;
      if (failure) throw failure;
      assertNoneHeldByOthers(request, holders);
      turn = this.findRunning(keys);
    }
    // There must be no "await" between the last look and this line, or two requests could start
    return this.start(keys, request, attempt);
  }

  private findRunning(keys: string[]): Promise<TurnResult> | undefined {
    for (const key of keys) {
      const turn = this.running.get(key);
      if (turn) return turn;
    }
    return undefined;
  }

  private start<T>(keys: string[], request: SeatRequest, attempt: () => Promise<T>): Promise<T> {
    const { userId, eventId, seatIds } = request;
    let holders: SeatHolders = new Map();

    const lookAndTry = async (): Promise<T> => {
      holders = await this.findHolders(eventId, seatIds);
      assertNoneHeldByOthers(request, holders);
      const result = await attempt();
      holders = new Map(seatIds.map((id) => [id, userId]));
      return result;
    };
    const release = (): void => {
      for (const key of keys) this.running.delete(key);
    };

    const result = lookAndTry();
    const turn = result.then(
      () => {
        release();
        return { holders };
      },
      (error: unknown) => {
        release();
        // If the database is down, everyone should hear it now and not wait for their own failure
        return error instanceof AppError ? { holders } : { holders, failure: error };
      },
    );
    for (const key of keys) this.running.set(key, turn);
    return result;
  }
}

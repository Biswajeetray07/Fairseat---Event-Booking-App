import type { SeatStatus } from "../../generated/prisma/client.js";

export interface SeatState {
  status: SeatStatus;
  holdExpiresAt: Date | null;
}

/** A seat whose hold has run out counts as available, even though its row still says HELD. */
export function currentSeatStatus({ status, holdExpiresAt }: SeatState, now: Date): SeatStatus {
  const holdRanOut = status === "HELD" && holdExpiresAt !== null && holdExpiresAt <= now;
  return holdRanOut ? "AVAILABLE" : status;
}

import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { errorMessage } from "../../lib/api-errors";
import { useUndoCheckIn } from "./check-in.hooks";
import type { TicketSeat } from "./check-in.types";
import { describeSeat, describeSeats } from "./describe-seat";

interface LastCheckInProps {
  eventId: string;
  checkInId: string;
  /** Everyone who was let in with this scan. */
  seats: TicketSeat[];
  /** While the next ticket is being checked. */
  disabled: boolean;
  /** Called when they press the button, so the answer about this scan can go away. */
  onUndo: () => void;
}

/** Who was let in last, with a way to take it back. Give it the check in's ID as its key. */
export function LastCheckIn({ eventId, checkInId, seats, disabled, onUndo }: LastCheckInProps) {
  const undo = useUndoCheckIn(eventId);
  const isGroup = seats.length > 1;

  if (undo.isSuccess) {
    return (
      <FormMessage tone="success">
        {isGroup
          ? "Undone. These tickets can be used again."
          : "Undone. This ticket can be used again."}
      </FormMessage>
    );
  }
  return (
    <section
      aria-label="The last check in"
      className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="caption-1 text-ink-secondary">Last let in</h2>
          <p className="body-5">{isGroup ? describeSeats(seats) : describeSeat(seats[0])}</p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          className="shrink-0"
          disabled={disabled || undo.isPending}
          onClick={() => {
            onUndo();
            undo.mutate(checkInId);
          }}
        >
          {undo.isPending ? "Undoing" : "Undo"}
        </Button>
      </div>
      {undo.isError && <FormMessage tone="error">{errorMessage(undo.error)}</FormMessage>}
    </section>
  );
}

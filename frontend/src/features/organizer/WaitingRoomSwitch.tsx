import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { ConfirmButton } from "../../components/ui/ConfirmButton";
import { FormMessage } from "../../components/ui/FormMessage";
import { useNow } from "../../hooks/useNow";
import { errorMessage } from "../../lib/api-errors";
import { formatDateTime } from "../../lib/format";
import { useSetWaitingRoom } from "./organizer.hooks";
import type { OwnEventDetail } from "./organizer.types";

/** Lets the organizer turn the waiting room on or off until ticket sales open. */
export function WaitingRoomSwitch({ event }: { event: OwnEventDetail }) {
  const change = useSetWaitingRoom(event.id);
  const now = useNow();
  const isOn = event.waitingRoom !== null;
  const isLocked = event.status === "PUBLISHED" && Date.parse(event.salesOpenAt) <= now;

  return (
    <section aria-labelledby="waiting-room-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <h2 id="waiting-room-title" className="heading-6">
            Waiting room
          </h2>
          <Badge tone={isOn ? "success" : "neutral"}>{isOn ? "On" : "Off"}</Badge>
        </div>
        <p className="body-3 text-ink-secondary">
          For events that will sell out fast. When sales open, everyone who is waiting gets a random
          place in line, so nobody wins by clicking faster.
        </p>
        {event.waitingRoom && (
          <p className="body-3 text-ink-secondary">
            Buyers can join from {formatDateTime(event.waitingRoom.opensAt, event.timeZone)}, an
            hour before sales open.
          </p>
        )}
      </div>

      {change.isError && <FormMessage tone="error">{errorMessage(change.error)}</FormMessage>}

      {isLocked ? (
        <p className="caption-2 text-ink-tertiary">
          Ticket sales are open, so this can no longer be changed.
        </p>
      ) : (
        <div className="flex">
          {isOn ? (
            <ConfirmButton
              label="Turn off the waiting room"
              question="Turn it off? Then everyone picks seats at the same moment when sales open, and the fastest clicks win."
              confirmLabel="Yes, turn it off"
              cancelLabel="Keep it on"
              busyLabel="Saving"
              isBusy={change.isPending}
              onConfirm={() => change.mutate(false)}
            />
          ) : (
            <Button
              variant="secondary"
              disabled={change.isPending}
              onClick={() => change.mutate(true)}
            >
              {change.isPending ? "Saving" : "Turn on the waiting room"}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

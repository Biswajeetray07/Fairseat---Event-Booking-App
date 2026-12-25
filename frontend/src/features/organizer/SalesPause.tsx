import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { ConfirmButton } from "../../components/ui/ConfirmButton";
import { FormMessage } from "../../components/ui/FormMessage";
import { useNow } from "../../hooks/useNow";
import { errorMessage } from "../../lib/api-errors";
import { useSetSalesPaused } from "./organizer.hooks";
import type { OwnEventDetail } from "./organizer.types";

/** Lets the organizer stop new sales of a published event for a while. */
export function SalesPause({ event }: { event: OwnEventDetail }) {
  const change = useSetSalesPaused(event.id);
  const now = useNow();
  // Nothing is sold any more after the start, so there is nothing to pause
  if (Date.parse(event.startsAt) <= now) return null;

  return (
    <section aria-labelledby="sales-pause-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <h2 id="sales-pause-title" className="heading-6">
            Ticket sales
          </h2>
          {event.salesPaused && <Badge tone="warning">Paused</Badge>}
        </div>
        <p className="body-3 text-ink-secondary">
          {event.salesPaused
            ? "Nobody can hold seats right now, and returned tickets are not offered to the waitlist. Tickets that were sold stay valid."
            : "If something is wrong, you can stop selling for a while. Tickets that were sold stay valid, and people who are holding seats can still pay for them."}
        </p>
      </div>

      {change.isError && <FormMessage tone="error">{errorMessage(change.error)}</FormMessage>}

      <div className="flex">
        {event.salesPaused ? (
          <Button disabled={change.isPending} onClick={() => change.mutate(false)}>
            {change.isPending ? "Saving" : "Go on with sales"}
          </Button>
        ) : (
          <ConfirmButton
            label="Pause ticket sales"
            question="Pause ticket sales? Nobody can hold seats until you go on with them. Buyers see a note about it on the page of the event."
            confirmLabel="Yes, pause them"
            cancelLabel="Keep selling"
            busyLabel="Saving"
            isBusy={change.isPending}
            onConfirm={() => change.mutate(true)}
          />
        )}
      </div>
    </section>
  );
}

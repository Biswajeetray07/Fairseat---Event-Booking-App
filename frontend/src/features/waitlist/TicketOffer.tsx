import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { errorMessage } from "../../lib/api-errors";
import { formatCountdown, formatMoney } from "../../lib/format";
import { useDeclineOffer } from "./waitlist.hooks";
import type { ReturnOffer } from "./waitlist.types";

interface TicketOfferProps {
  eventId: string;
  offer: ReturnOffer;
  serverNow: number;
}

/** A returned ticket that this person can have, until the time runs out. */
export function TicketOffer({ eventId, offer, serverNow }: TicketOfferProps) {
  const decline = useDeclineOffer(eventId);

  return (
    <aside
      aria-labelledby="ticket-offer-title"
      className="flex flex-col gap-6 rounded-2xl border border-line bg-surface p-4 md:p-6"
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="ticket-offer-title" className="heading-6">
            A ticket for you
          </h2>
          <p className="caption-2 text-ink-secondary">
            <span role="timer" className="body-4 text-ink tabular-nums">
              {formatCountdown(Date.parse(offer.expiresAt) - serverNow)}
            </span>{" "}
            left to decide
          </p>
        </div>
        <p className="body-6 text-ink-secondary">
          Someone returned this ticket, and you are next on the waitlist. If the time runs out, it
          goes to the next person and you lose your place.
        </p>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-subtle px-3 py-2">
        <div className="flex flex-col">
          <span className="body-4">
            Row {offer.rowLabel}, seat {offer.number}
          </span>
          <span className="caption-2 text-ink-secondary">
            {offer.section} · {offer.tier}
          </span>
        </div>
        <span className="body-1 tabular-nums">{formatMoney(offer.price, offer.currency)}</span>
      </div>

      <FormMessage tone="info">
        You cannot pay for returned tickets yet. We are still building that part.
      </FormMessage>
      {decline.isError && <FormMessage tone="error">{errorMessage(decline.error)}</FormMessage>}

      <div className="flex flex-col gap-2">
        <Button
          variant="secondary"
          disabled={decline.isPending}
          onClick={() => decline.mutate(offer.id)}
        >
          {decline.isPending ? "Passing it on" : "I do not want this ticket"}
        </Button>
        <p className="caption-2 text-ink-tertiary">
          If you say no, you keep your place on the waitlist for other tickets.
        </p>
      </div>
    </aside>
  );
}

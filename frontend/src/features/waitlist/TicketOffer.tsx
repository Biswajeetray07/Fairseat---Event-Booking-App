import { useNavigate } from "react-router";
import { Button } from "../../components/ui/Button";
import { ConfirmButton } from "../../components/ui/ConfirmButton";
import { FormMessage } from "../../components/ui/FormMessage";
import { errorMessage } from "../../lib/api-errors";
import { formatCountdown, formatMoney } from "../../lib/format";
import { useBuyOffer, useDeclineOffer } from "./waitlist.hooks";
import type { ReturnOffer } from "./waitlist.types";

interface TicketOfferProps {
  eventId: string;
  offer: ReturnOffer;
  serverNow: number;
}

/** A returned ticket that this person can have, until the time runs out. */
export function TicketOffer({ eventId, offer, serverNow }: TicketOfferProps) {
  const navigate = useNavigate();
  const buy = useBuyOffer(eventId);
  const decline = useDeclineOffer(eventId);
  const isBusy = buy.isPending || decline.isPending;
  const error = buy.error ?? decline.error;

  function openBooking(): void {
    decline.reset();
    buy.mutate(offer.id, { onSuccess: ({ id }) => void navigate(`/bookings/${id}`) });
  }

  function passOn(): void {
    buy.reset();
    decline.mutate(offer.id);
  }

  return (
    <aside
      aria-labelledby="ticket-offer-title"
      className="flex flex-col gap-6 rounded-2xl border border-line bg-surface p-4 shadow-soft md:p-6"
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
            left to buy it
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

      {error && <FormMessage tone="error">{errorMessage(error)}</FormMessage>}

      <div className="flex flex-col gap-2">
        <Button disabled={isBusy} onClick={openBooking}>
          {buy.isPending
            ? "Opening your booking"
            : offer.bookingId
              ? "Go to your booking"
              : "Buy this ticket"}
        </Button>
        <ConfirmButton
          label="I do not want this ticket"
          question="Pass this ticket on? It goes to the next person on the waitlist, and you cannot get it back. You keep your place for other tickets."
          confirmLabel="Yes, pass it on"
          cancelLabel="Keep the offer"
          busyLabel="Passing it on"
          isBusy={decline.isPending}
          disabled={buy.isPending}
          onConfirm={passOn}
        />
      </div>
    </aside>
  );
}

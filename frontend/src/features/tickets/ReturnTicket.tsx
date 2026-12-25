import { Button } from "../../components/ui/Button";
import { ConfirmButton } from "../../components/ui/ConfirmButton";
import { FormMessage } from "../../components/ui/FormMessage";
import { Skeleton } from "../../components/ui/Skeleton";
import { useNow } from "../../hooks/useNow";
import { errorMessage } from "../../lib/api-errors";
import { formatCountdown, formatDateTime, formatMoney, formatNumber } from "../../lib/format";
import { useChangeReturn, useTicketReturn } from "./tickets.hooks";
import type { Ticket, TicketReturn } from "./tickets.types";

function describeWaitlist(peopleWaiting: number): string {
  if (peopleWaiting === 0) return "Nobody is on the waitlist yet.";
  if (peopleWaiting === 1) return "1 person is on the waitlist.";
  return `${formatNumber(peopleWaiting)} people are on the waitlist.`;
}

function describe(ticketReturn: TicketReturn, isShared: boolean, timeZone: string): string {
  const refund = formatMoney(ticketReturn.refundAmount, ticketReturn.currency);

  switch (ticketReturn.status) {
    case "NOT_THE_BUYER":
      return "Only the person who bought this ticket can resell it, because the refund goes to them. You can give it back to them with a link.";
    case "CLOSED":
      return "Tickets can only be resold until 24 hours before the event, so this one stays yours.";
    case "LISTED":
      if (ticketReturn.isEnding) {
        return `We do not offer it to anyone else. The person who is deciding right now can still buy it, and then you get ${refund} back. If they do not, the ticket stays yours.`;
      }
      return `Your ticket is offered to the waitlist until ${formatDateTime(ticketReturn.closesAt, timeZone)}. If someone buys it, you get ${refund} back and an email. Until then it stays yours, and the QR code keeps working. ${describeWaitlist(ticketReturn.peopleWaiting)}`;
    case "NOT_LISTED":
      return isShared
        ? "Turn off the link to this ticket first. A ticket cannot be shared and resold at the same time."
        : `We offer it to the waitlist at the price you paid. If someone buys it, you get ${refund} back. If nobody does, you keep the ticket. ${describeWaitlist(ticketReturn.peopleWaiting)}`;
  }
}

/** Lets the buyer offer this ticket to the waitlist, and take it back again. */
export function ReturnTicket({ ticket }: { ticket: Ticket }) {
  const now = useNow();
  const ticketReturn = useTicketReturn(ticket.id);
  const change = useChangeReturn(ticket.id);

  if (Date.parse(ticket.event.startsAt) <= now) return null;

  const isShared = ticket.share !== null && Date.parse(ticket.share.expiresAt) > now;
  const error = change.error ?? (ticketReturn.data ? null : ticketReturn.error);
  const status = ticketReturn.data?.status;
  const isEnding = ticketReturn.data?.isEnding === true;
  const offeredUntil = ticketReturn.data?.offeredUntil;
  const decisionTimeLeft = offeredUntil ? Date.parse(offeredUntil) - now : 0;

  return (
    <section
      aria-labelledby="return-ticket-title"
      className="flex flex-col gap-6 rounded-3xl border border-line bg-surface p-6"
    >
      <div className="flex flex-col gap-2">
        <h2 id="return-ticket-title" className="heading-6">
          {status === "LISTED" ? "On offer for resale" : "Can't go? Resell this ticket"}
        </h2>
        {ticketReturn.data ? (
          <p className="body-6 text-ink-secondary">
            {describe(ticketReturn.data, isShared, ticket.event.timeZone)}
          </p>
        ) : (
          ticketReturn.isPending && (
            <div role="status" aria-label="Loading whether you can resell this ticket">
              <Skeleton className="h-10 rounded-xl" />
            </div>
          )
        )}
      </div>

      {error && <FormMessage tone="error">{errorMessage(error)}</FormMessage>}

      {ticketReturn.isError && !ticketReturn.data && (
        <Button variant="secondary" onClick={() => void ticketReturn.refetch()}>
          Try again
        </Button>
      )}
      {status === "NOT_LISTED" && !isShared && (
        <ConfirmButton
          label="Offer it to the waitlist"
          question="Offer your ticket? Once someone has bought it, you cannot get it back. Until then you can change your mind, but a person who is deciding about it at that moment may still buy it."
          confirmLabel="Yes, offer it"
          cancelLabel="Not now"
          busyLabel="Offering your ticket"
          isBusy={change.isPending}
          onConfirm={() => change.mutate("list")}
        />
      )}
      {decisionTimeLeft > 0 && (
        <FormMessage tone="info">
          Someone from the waitlist is deciding about your ticket. If they do not buy it within{" "}
          {formatCountdown(decisionTimeLeft)},{" "}
          {isEnding ? "you keep it." : "it goes to the next person."}
        </FormMessage>
      )}
      {status === "LISTED" && (
        <Button
          variant="secondary"
          disabled={change.isPending}
          onClick={() => change.mutate(isEnding ? "list" : "withdraw")}
        >
          {change.isPending
            ? "Saving"
            : isEnding
              ? "Offer it to others after all"
              : "Keep my ticket"}
        </Button>
      )}
    </section>
  );
}

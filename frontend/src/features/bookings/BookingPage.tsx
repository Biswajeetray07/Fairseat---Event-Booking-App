import { CircleNotchIcon, ReceiptXIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useParams, useSearchParams } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { ConfirmButton } from "../../components/ui/ConfirmButton";
import { Container } from "../../components/ui/Container";
import { FormMessage } from "../../components/ui/FormMessage";
import { Skeleton } from "../../components/ui/Skeleton";
import { StateMessage } from "../../components/ui/StateMessage";
import { useNow } from "../../hooks/useNow";
import { usePageTitle } from "../../hooks/usePageTitle";
import { ApiError } from "../../lib/api";
import { formatCountdown, formatMoney } from "../../lib/format";
import { statusAt } from "./booking-status";
import { headingOf, mayHavePaid, viewOf } from "./booking-view";
import { useBooking, useCheckPayment, useReleaseBooking, useStartPayment } from "./bookings.hooks";
import type { Booking } from "./bookings.types";
import { BookingSummary } from "./BookingSummary";

/** The question before giving seats back, which differs for a ticket from the waitlist. */
function releaseTexts(booking: Booking) {
  const refund = mayHavePaid(booking)
    ? " If you have already paid, you get a full refund and no tickets."
    : "";
  return booking.fromWaitlist
    ? {
        label: "I do not want this ticket",
        question: `Pass this ticket on? It goes to the next person on the waitlist, and you cannot get it back. You keep your place for other tickets.${refund}`,
        confirmLabel: "Yes, pass it on",
        cancelLabel: "Keep it",
        busyLabel: "Passing it on",
      }
    : {
        label: "Release these seats",
        question: `Release your seats? Others can take them at once. It also counts as one of the 3 times you can hold seats for an event in an hour without paying.${refund}`,
        confirmLabel: "Yes, release them",
        cancelLabel: "Keep my seats",
        busyLabel: "Releasing your seats",
      };
}

function BookingContent({ booking, hasJustPaid }: { booking: Booking; hasJustPaid: boolean }) {
  const now = useNow();
  const release = useReleaseBooking(booking.id);
  const payment = useStartPayment(booking.id);

  const isHeld = statusAt(booking, now) === "PENDING";
  // The server refuses it then, so the page says so before anyone tries
  const isTooLateToPay = now >= Date.parse(booking.payBefore);
  const view = viewOf(booking, now, hasJustPaid);
  const { title, text } = headingOf(booking, view, isHeld);
  const isLeaving = payment.isPending || Boolean(payment.data?.checkoutUrl);
  const hasTickets = booking.seats.some((seat) => !seat.refund);

  function openCheckout(): void {
    payment.mutate(undefined, {
      onSuccess: ({ checkoutUrl }) => {
        if (checkoutUrl) window.location.assign(checkoutUrl);
      },
    });
  }

  return (
    <Container className="pt-16">
      <div className="mx-auto flex max-w-2xl flex-col gap-8">
        <header className="flex flex-col gap-3">
          {view === "confirming" && (
            <CircleNotchIcon
              size={40}
              aria-hidden="true"
              className="animate-spin text-ink-secondary motion-reduce:animate-none"
            />
          )}
          {view === "pay" && (
            <>
              <p className="caption-1 text-ink-secondary">Time left to pay</p>
              <p
                role="timer"
                aria-label="Time left to pay"
                className="heading-2 md:heading-1 tabular-nums"
              >
                {formatCountdown(Date.parse(booking.expiresAt) - now)}
              </p>
            </>
          )}
          {view === "confirmed" && (
            <div className="flex">
              <Badge tone="success">Paid</Badge>
            </div>
          )}
          <h1 className={view === "pay" ? "heading-5" : "heading-4"}>{title}</h1>
          <p className="body-3 text-ink-secondary">{text}</p>
        </header>

        <BookingSummary booking={booking} />

        {payment.isError && <FormMessage tone="error">{payment.error.message}</FormMessage>}
        {release.isError && <FormMessage tone="error">{release.error.message}</FormMessage>}

        {view === "pay" && (
          <div className="flex flex-col gap-2">
            <Button disabled={isLeaving || isTooLateToPay} onClick={openCheckout}>
              {isLeaving
                ? "Opening the payment page"
                : `Pay ${formatMoney(booking.total, booking.currency)}`}
            </Button>
            {isTooLateToPay && (
              <FormMessage tone="info">
                There is less than a minute left, which is too short to pay.{" "}
                {booking.fromWaitlist
                  ? "When the time is up, the ticket goes to the next person on the waitlist."
                  : "When the time is up, the seats are back on sale and you can pick them again."}
              </FormMessage>
            )}
            <ConfirmButton
              {...releaseTexts(booking)}
              isBusy={release.isPending}
              disabled={isLeaving}
              onConfirm={() => release.mutate()}
            />
            <p className="caption-2 text-ink-tertiary">
              You pay on a test page, and no real money moves. If it asks for a card, use a test
              card and never a real one.
            </p>
          </div>
        )}

        {view !== "pay" && (
          <div className="flex flex-col gap-2">
            {view === "confirmed" && hasTickets && (
              <ButtonLink to="/tickets">See your tickets</ButtonLink>
            )}
            {/* Nothing to do while the payment is being confirmed, and a wrong click could cost
                them the seats that they have just paid for */}
            {view !== "confirming" && !(view === "confirmed" && hasTickets) && (
              <ButtonLink to={`/events/${booking.event.id}`}>
                {view === "confirmed" || booking.fromWaitlist
                  ? "Go to the event"
                  : "Pick seats again"}
              </ButtonLink>
            )}
            <ButtonLink to="/bookings" variant="secondary">
              See all your bookings
            </ButtonLink>
          </div>
        )}
      </div>
    </Container>
  );
}

function BookingPageSkeleton() {
  return (
    <Container className="pt-16">
      <div
        role="status"
        aria-label="Loading your booking"
        className="mx-auto flex max-w-2xl flex-col gap-8"
      >
        <div className="flex flex-col gap-3">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-12 w-40" />
          <Skeleton className="h-6 w-full" />
        </div>
        <Skeleton className="h-64 rounded-2xl" />
        <Skeleton className="h-10 w-full" />
      </div>
    </Container>
  );
}

function BookingLoader({ id }: { id: string }) {
  // The address that the payment page sends buyers to after paying. It is not a proof.
  const [searchParams] = useSearchParams();
  const hasJustPaid = searchParams.get("checkout") === "done";
  const booking = useBooking(id, hasJustPaid);
  useCheckPayment(id, hasJustPaid);
  usePageTitle("Your booking");

  if (booking.isPending) return <BookingPageSkeleton />;

  if (booking.isError) {
    const isMissing = booking.error instanceof ApiError && booking.error.status === 404;
    return (
      <Container className="pt-16">
        {isMissing ? (
          <StateMessage
            icon={ReceiptXIcon}
            title="This booking does not exist"
            description="The link may be wrong, or the booking may belong to another account."
            action={<ButtonLink to="/events">Browse events</ButtonLink>}
          />
        ) : (
          <StateMessage
            role="alert"
            icon={WarningCircleIcon}
            title="Your booking could not be loaded"
            description={booking.error.message}
            action={
              <Button variant="secondary" onClick={() => void booking.refetch()}>
                Try again
              </Button>
            }
          />
        )}
      </Container>
    );
  }

  return <BookingContent booking={booking.data} hasJustPaid={hasJustPaid} />;
}

export function BookingPage() {
  const { id = "" } = useParams();
  // The key starts everything afresh for another booking, including its payment key
  return <BookingLoader key={id} id={id} />;
}

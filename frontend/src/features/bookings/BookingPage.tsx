import { ReceiptXIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useParams } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { Container } from "../../components/ui/Container";
import { FormMessage } from "../../components/ui/FormMessage";
import { Skeleton } from "../../components/ui/Skeleton";
import { StateMessage } from "../../components/ui/StateMessage";
import { useNow } from "../../hooks/useNow";
import { usePageTitle } from "../../hooks/usePageTitle";
import { ApiError } from "../../lib/api";
import { formatCountdown, formatMoney } from "../../lib/format";
import { statusAt } from "./booking-status";
import { headingOf, viewOf } from "./booking-view";
import { useBooking, useReleaseBooking, useStartPayment } from "./bookings.hooks";
import type { Booking } from "./bookings.types";
import { BookingSummary } from "./BookingSummary";
import { hasVisitedCheckout, rememberCheckoutVisit } from "./checkout-visits";

interface BookingContentProps {
  booking: Booking;
  hasBeenToCheckout: boolean;
  onCheckoutVisit: () => void;
}

function BookingContent({ booking, hasBeenToCheckout, onCheckoutVisit }: BookingContentProps) {
  const now = useNow();
  const release = useReleaseBooking(booking.id);
  const payment = useStartPayment(booking.id);

  const isHeld = statusAt(booking, now) === "PENDING";
  const view = viewOf(booking, now, hasBeenToCheckout);
  const { title, text } = headingOf(booking, view, isHeld);
  const isLeaving = payment.isPending || payment.isSuccess;
  const hasTickets = booking.seats.some((seat) => !seat.refund);
  const releaseLabel = booking.fromWaitlist
    ? { idle: "I do not want this ticket", busy: "Passing it on" }
    : { idle: "Release these seats", busy: "Releasing your seats" };

  function openCheckout(): void {
    payment.mutate(undefined, {
      onSuccess: ({ checkoutUrl }) => {
        if (!checkoutUrl) return;
        rememberCheckoutVisit(booking.id);
        onCheckoutVisit();
        window.location.assign(checkoutUrl);
      },
    });
  }

  return (
    <Container className="pt-16">
      <div className="mx-auto flex max-w-2xl flex-col gap-8">
        <header className="flex flex-col gap-3">
          {isHeld && (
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
          <h1 className={isHeld ? "heading-5" : "heading-4"}>{title}</h1>
          <p className="body-3 text-ink-secondary">{text}</p>
        </header>

        <BookingSummary booking={booking} />

        {payment.isError && <FormMessage tone="error">{payment.error.message}</FormMessage>}
        {release.isError && <FormMessage tone="error">{release.error.message}</FormMessage>}

        {isHeld && (
          <div className="flex flex-col gap-2">
            <Button
              variant={view === "pay" ? "primary" : "secondary"}
              disabled={isLeaving}
              onClick={openCheckout}
            >
              {isLeaving
                ? "Opening the payment page"
                : view === "pay"
                  ? `Pay ${formatMoney(booking.total, booking.currency)}`
                  : "Not paid yet? Open the payment page again"}
            </Button>
            <Button
              variant="secondary"
              disabled={release.isPending || isLeaving}
              onClick={() => release.mutate()}
            >
              {release.isPending ? releaseLabel.busy : releaseLabel.idle}
            </Button>
            {view === "confirming" && (
              <p className="caption-2 text-ink-secondary">
                If you have already paid and you still press this, you will get a full refund and no
                tickets.
              </p>
            )}
            <p className="caption-2 text-ink-tertiary">
              You pay on a test page, and no real money moves. If it asks for a card, use a test
              card and never a real one.{" "}
              {booking.fromWaitlist
                ? "If you do not want the ticket, you keep your place on the waitlist."
                : "Releasing counts as one of the 3 times you can hold seats for an event in 30 minutes without paying."}
            </p>
          </div>
        )}

        {!isHeld && (
          <div className="flex flex-col gap-2">
            {view === "confirmed" && hasTickets ? (
              <ButtonLink to="/tickets">See your tickets</ButtonLink>
            ) : (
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
  const [hasBeenToCheckout, setHasBeenToCheckout] = useState(() => hasVisitedCheckout(id));
  const booking = useBooking(id, hasBeenToCheckout);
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

  return (
    <BookingContent
      booking={booking.data}
      hasBeenToCheckout={hasBeenToCheckout}
      onCheckoutVisit={() => setHasBeenToCheckout(true)}
    />
  );
}

export function BookingPage() {
  const { id = "" } = useParams();
  // The key starts everything afresh for another booking, including its payment key
  return <BookingLoader key={id} id={id} />;
}

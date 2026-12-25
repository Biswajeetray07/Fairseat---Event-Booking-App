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
import { describeRefund, statusAt } from "./booking-status";
import { useBooking, useReleaseBooking, useStartPayment } from "./bookings.hooks";
import type { Booking } from "./bookings.types";
import { BookingSummary } from "./BookingSummary";
import { hasVisitedCheckout, rememberCheckoutVisit } from "./checkout-visits";

/**
 * What the page is about right now:
 * - pay: the seats are held and waiting to be paid for
 * - confirming: the buyer has been to the payment page, and we wait to hear whether they paid
 * - confirmed: paid, and the seats are theirs
 * - refunded: paid, but the money is going back
 * - ended: the hold ran out or was released, and nothing was paid
 */
type View = "pay" | "confirming" | "confirmed" | "refunded" | "ended";

function viewOf(booking: Booking, now: number, hasBeenToCheckout: boolean): View {
  const status = statusAt(booking, now);
  if (status === "CONFIRMED") return "confirmed";
  if (booking.payment?.refund) return "refunded";
  if (hasBeenToCheckout && booking.payment?.status === "PENDING") return "confirming";
  return status === "PENDING" ? "pay" : "ended";
}

function headingOf(booking: Booking, view: View, isHeld: boolean): { title: string; text: string } {
  const refund = booking.payment?.refund;
  if (view === "refunded" && refund) return describeRefund(refund, booking.currency);

  switch (view) {
    case "pay":
      return {
        title: "Your seats are held",
        text: "Nobody else can take them until the time runs out. Nothing has been charged yet.",
      };
    case "confirming":
      if (booking.status === "CANCELLED") {
        return {
          title: "You released these seats",
          text: "They went back on sale right away. If you had already paid, you will get a full refund. This page updates by itself.",
        };
      }
      return {
        title: "Confirming your payment",
        text: isHeld
          ? "This usually takes a few seconds, and this page updates by itself. Your seats stay held in the meantime."
          : "Your hold has run out. If your payment went through, you get your tickets if the seats are still free, and a full refund if they are not. This page updates by itself.",
      };
    case "confirmed":
      return {
        title: "These seats are yours",
        text: "Your payment is confirmed, and there is one ticket for each seat.",
      };
    // "refunded" was answered above, because viewOf only chooses it when there is a refund
    case "refunded":
    case "ended":
      return booking.status === "CANCELLED"
        ? {
            title: "You released these seats",
            text: "They went back on sale right away. Nothing was charged.",
          }
        : {
            title: "Your hold ran out",
            text: "The 10 minutes are over, so these seats are back on sale. Nothing was charged. You can pick seats again if they are still free.",
          };
  }
}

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
              {release.isPending ? "Releasing your seats" : "Release these seats"}
            </Button>
            {view === "confirming" && (
              <p className="caption-2 text-ink-secondary">
                If you have already paid and you release these seats, you will get a full refund and
                no tickets.
              </p>
            )}
            <p className="caption-2 text-ink-tertiary">
              You pay on a test page, and no real money moves. If it asks for a card, use a test
              card and never a real one. Releasing counts as one of the 3 times you can hold seats
              for an event in 30 minutes without paying.
            </p>
          </div>
        )}

        {!isHeld && (
          <div className="flex flex-col gap-2">
            {view === "confirmed" ? (
              <ButtonLink to="/tickets">See your tickets</ButtonLink>
            ) : (
              <ButtonLink to={`/events/${booking.event.id}`}>Pick seats again</ButtonLink>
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

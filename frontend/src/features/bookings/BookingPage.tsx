import { ReceiptXIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { Container } from "../../components/ui/Container";
import { FormMessage } from "../../components/ui/FormMessage";
import { Skeleton } from "../../components/ui/Skeleton";
import { StateMessage } from "../../components/ui/StateMessage";
import { useNow } from "../../hooks/useNow";
import { usePageTitle } from "../../hooks/usePageTitle";
import { ApiError } from "../../lib/api";
import { formatCountdown } from "../../lib/format";
import { useBooking, useReleaseBooking } from "./bookings.hooks";
import type { Booking, BookingStatus } from "./bookings.types";
import { BookingSummary } from "./BookingSummary";

const HEADINGS: Record<Exclude<BookingStatus, "PENDING">, { title: string; text: string }> = {
  CONFIRMED: {
    title: "These seats are yours",
    text: "Your payment is confirmed and your tickets are ready.",
  },
  EXPIRED: {
    title: "Your hold ran out",
    text: "The 10 minutes are over, so these seats are back on sale. You can pick seats again if they are still free.",
  },
  CANCELLED: {
    title: "You released these seats",
    text: "They went back on sale right away. Nothing was charged.",
  },
};

/** A hold counts as run out the moment its time is up, before the server says so. */
function statusAt(booking: Booking, now: number): BookingStatus {
  const hasRunOut = booking.status === "PENDING" && Date.parse(booking.expiresAt) <= now;
  return hasRunOut ? "EXPIRED" : booking.status;
}

function BookingContent({ booking }: { booking: Booking }) {
  const now = useNow();
  const release = useReleaseBooking(booking.id);
  const status = statusAt(booking, now);
  const eventPath = `/events/${booking.event.id}`;

  return (
    <Container className="pt-16">
      <div className="mx-auto flex max-w-2xl flex-col gap-8">
        {status === "PENDING" ? (
          <header className="flex flex-col gap-3">
            <p className="caption-1 text-ink-secondary">Time left to pay</p>
            <p
              role="timer"
              aria-label="Time left to pay"
              className="heading-2 md:heading-1 tabular-nums"
            >
              {formatCountdown(Date.parse(booking.expiresAt) - now)}
            </p>
            <h1 className="heading-5">Your seats are held</h1>
            <p className="body-3 text-ink-secondary">
              Nobody else can take them until the time runs out. Nothing has been charged.
            </p>
          </header>
        ) : (
          <header className="flex flex-col gap-3">
            <h1 className="heading-4">{HEADINGS[status].title}</h1>
            <p className="body-3 text-ink-secondary">{HEADINGS[status].text}</p>
          </header>
        )}

        <BookingSummary booking={booking} />

        {release.isError && <FormMessage tone="error">{release.error.message}</FormMessage>}

        {status === "PENDING" && (
          <div className="flex flex-col gap-2">
            <Button
              variant="secondary"
              disabled={release.isPending}
              onClick={() => release.mutate()}
            >
              {release.isPending ? "Releasing your seats" : "Release these seats"}
            </Button>
            <p className="caption-2 text-ink-tertiary">
              Releasing counts as one of the 3 times you can hold seats for an event in 30 minutes
              without paying.
            </p>
          </div>
        )}
        {(status === "EXPIRED" || status === "CANCELLED") && (
          <ButtonLink to={eventPath}>Pick seats again</ButtonLink>
        )}
        {status === "CONFIRMED" && (
          <ButtonLink to={eventPath} variant="secondary">
            Back to the event
          </ButtonLink>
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

export function BookingPage() {
  const { id = "" } = useParams();
  const booking = useBooking(id);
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

  return <BookingContent key={booking.data.id} booking={booking.data} />;
}

import { TicketIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { Container } from "../../components/ui/Container";
import { Skeleton } from "../../components/ui/Skeleton";
import { StateMessage } from "../../components/ui/StateMessage";
import { usePageTitle } from "../../hooks/usePageTitle";
import { BookingRow } from "./BookingRow";
import { useBookings } from "./bookings.hooks";

function BookingList() {
  // Read once, so every row compares against the same moment
  const [now] = useState(() => Date.now());
  const bookings = useBookings({});

  if (bookings.isPending) {
    return (
      <div role="status" aria-label="Loading your bookings" className="flex flex-col gap-4">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
      </div>
    );
  }

  if (bookings.isError) {
    return (
      <StateMessage
        role="alert"
        icon={WarningCircleIcon}
        title="Your bookings could not be loaded"
        description={bookings.error.message}
        action={
          <Button variant="secondary" onClick={() => void bookings.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  if (bookings.data.length === 0) {
    return (
      <StateMessage
        icon={TicketIcon}
        title="You have no bookings yet"
        description="Seats you hold or buy show up here, together with any refunds."
        action={<ButtonLink to="/events">Browse events</ButtonLink>}
      />
    );
  }

  return (
    <ul className="flex flex-col gap-4">
      {bookings.data.map((booking) => (
        <li key={booking.id}>
          <BookingRow booking={booking} now={now} />
        </li>
      ))}
    </ul>
  );
}

export function BookingsPage() {
  usePageTitle("My bookings");

  return (
    <Container className="flex flex-col gap-10 pt-16">
      <div className="flex max-w-2xl flex-col gap-4">
        <h1 className="heading-4 md:heading-3">My bookings</h1>
        <p className="body-3 text-ink-secondary">
          The seats you hold, the ones you have bought, and any refunds. The newest comes first.
        </p>
      </div>
      <BookingList />
    </Container>
  );
}

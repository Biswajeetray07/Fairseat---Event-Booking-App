import { useLocation } from "react-router";
import { Button } from "../../components/ui/Button";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { FormMessage } from "../../components/ui/FormMessage";
import { Skeleton } from "../../components/ui/Skeleton";
import { errorMessage } from "../../lib/api-errors";
import { formatNumber } from "../../lib/format";
import { useSession } from "../auth/auth.hooks";
import { useChangeWaitlist, useWaitlistPlace } from "./waitlist.hooks";
import type { WaitlistPlace } from "./waitlist.types";

interface WaitlistPanelProps {
  eventId: string;
  serverNow: number;
}

function describePlace({ peopleAhead }: WaitlistPlace): string {
  if (!peopleAhead) return "You are first on the waitlist.";
  const people = peopleAhead === 1 ? "1 person" : `${formatNumber(peopleAhead)} people`;
  return `You are on the waitlist, with ${people} ahead of you.`;
}

/** The place of a signed-in user, with the button that changes it. */
function OwnPlace({ eventId, serverNow }: WaitlistPanelProps) {
  const place = useWaitlistPlace(eventId, true);
  const change = useChangeWaitlist(eventId);

  if (place.isPending) {
    return (
      <div role="status" aria-label="Loading your place on the waitlist">
        <Skeleton className="h-10 rounded-xl" />
      </div>
    );
  }
  if (!place.data) {
    return (
      <>
        <FormMessage tone="error">{errorMessage(place.error)}</FormMessage>
        <Button variant="secondary" onClick={() => void place.refetch()}>
          Try again
        </Button>
      </>
    );
  }
  if (serverNow >= Date.parse(place.data.closesAt)) {
    return (
      <FormMessage tone="info">
        The waitlist is closed, because tickets can only be returned until 24 hours before the
        event.
      </FormMessage>
    );
  }

  const isWaiting = place.data.status === "WAITING";
  return (
    <>
      {place.data.status === "MISSED" && (
        <FormMessage tone="info">
          A ticket was offered to you, but the time ran out and you lost your place. You can join
          again at the back.
        </FormMessage>
      )}
      {isWaiting && <FormMessage tone="success">{describePlace(place.data)}</FormMessage>}
      {change.isError && <FormMessage tone="error">{errorMessage(change.error)}</FormMessage>}
      {isWaiting ? (
        <div className="flex flex-col gap-2">
          <Button
            variant="secondary"
            disabled={change.isPending}
            onClick={() => change.mutate("leave")}
          >
            {change.isPending ? "Leaving the waitlist" : "Leave the waitlist"}
          </Button>
          <p className="caption-2 text-ink-tertiary">
            If you leave and join again, you start at the back.
          </p>
        </div>
      ) : (
        <Button disabled={change.isPending} onClick={() => change.mutate("join")}>
          {change.isPending ? "Joining the waitlist" : "Join the waitlist"}
        </Button>
      )}
    </>
  );
}

/** Takes the place of the list of picked seats while there is no seat to pick. */
export function WaitlistPanel({ eventId, serverNow }: WaitlistPanelProps) {
  const location = useLocation();
  const { user, isLoading } = useSession();

  return (
    <aside
      aria-labelledby="waitlist-title"
      className="flex flex-col gap-6 rounded-2xl border border-line bg-surface p-4 md:p-6 lg:sticky lg:top-24"
    >
      <div className="flex flex-col gap-2">
        <h2 id="waitlist-title" className="heading-6">
          No seat is free right now
        </h2>
        <p className="body-6 text-ink-secondary">
          Returned tickets go to the waitlist at their original price, in the order in which people
          joined. When it is your turn, we send you an email and you have 10 minutes to buy it.
          Seats that someone holds without paying come back on the map.
        </p>
      </div>
      {user ? (
        <OwnPlace eventId={eventId} serverNow={serverNow} />
      ) : isLoading ? (
        <Skeleton className="h-10 rounded-xl" />
      ) : (
        <ButtonLink to="/sign-in" state={{ from: location.pathname }}>
          Sign in to join the waitlist
        </ButtonLink>
      )}
    </aside>
  );
}

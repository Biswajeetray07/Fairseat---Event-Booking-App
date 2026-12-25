import { CalendarXIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { FormMessage } from "../../components/ui/FormMessage";
import { StateMessage } from "../../components/ui/StateMessage";
import { useNow } from "../../hooks/useNow";
import { usePageTitle } from "../../hooks/usePageTitle";
import { formatDateTime, formatNumber } from "../../lib/format";
import type { OwnEventDetail } from "../organizer/organizer.types";
import { OrganizerPageFrame } from "../organizer/OrganizerPageFrame";
import { OwnEventLoader } from "../organizer/OwnEventLoader";
import { CameraScanner } from "./CameraScanner";
import { useCheckIn, useCheckInGroup, useCheckInProgress } from "./check-in.hooks";
import type { Scan, TicketSeat } from "./check-in.types";
import { LastCheckIn } from "./LastCheckIn";
import { ManualEntry } from "./ManualEntry";
import { ScanResult } from "./ScanResult";

/** Enough to look up and read the seat. Whoever is faster can tap "Next ticket". */
const ACCEPTED_SHOWN_MS = 3_000;

interface LetIn {
  checkInId: string;
  seats: TicketSeat[];
}

/**
 * One ticket after the other: scan it, and show the answer. After a valid ticket it moves on by
 * itself. Everything else waits for a tap, because someone has to be stopped or helped, or a group
 * has more tickets on the same phone.
 */
function Door({ eventId }: { eventId: string }) {
  const one = useCheckIn(eventId);
  const group = useCheckInGroup(eventId);
  const [lastLetIn, setLastLetIn] = useState<LetIn | null>(null);
  const { reset: resetOne } = one;
  const { reset: resetGroup } = group;

  const next = useCallback(() => {
    resetOne();
    resetGroup();
  }, [resetOne, resetGroup]);

  const movesOn = group.isIdle ? one.data?.others.length === 0 : group.isSuccess;
  useEffect(() => {
    if (!movesOn) return;
    const timer = setTimeout(next, ACCEPTED_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [movesOn, next]);

  function send(scan: Scan): void {
    one.mutate(scan, {
      onSuccess: (ticket) => setLastLetIn({ checkInId: scan.checkInId, seats: [ticket] }),
    });
  }

  function letInOthers(): void {
    if (!one.variables) return;
    const { checkInId } = one.variables;
    group.mutate(checkInId, {
      onSuccess: (tickets) => setLastLetIn({ checkInId, seats: tickets }),
    });
  }

  const check = (code: string) => send({ code, checkInId: crypto.randomUUID() });

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6">
      {/* The answer covers the camera, which stays on for the next ticket */}
      <div className="grid *:[grid-area:1/1]">
        <CameraScanner isActive={one.isIdle} onScan={check} />
        {!one.isIdle && (
          <ScanResult
            answer={
              group.isPending
                ? { type: "checking", text: "Checking in the others" }
                : group.isError
                  ? { type: "group-failed", error: group.error }
                  : group.isSuccess
                    ? { type: "group", tickets: group.data }
                    : one.isError
                      ? { type: "failed", error: one.error }
                      : one.isSuccess
                        ? { type: "one", ticket: one.data }
                        : { type: "checking", text: "Checking the ticket" }
            }
            onNext={next}
            // The same scan as before, in case the server did let them in
            onRetry={group.isError ? letInOthers : () => one.variables && send(one.variables)}
            onLetInOthers={letInOthers}
          />
        )}
      </div>
      {lastLetIn && (
        <LastCheckIn
          key={lastLetIn.checkInId}
          eventId={eventId}
          checkInId={lastLetIn.checkInId}
          seats={lastLetIn.seats}
          disabled={one.isPending || group.isPending}
          onUndo={next}
        />
      )}
      <ManualEntry disabled={!one.isIdle} onSubmit={check} />
      <p className="caption-2 text-ink-tertiary">
        The picture from your camera stays in this browser. To check people in at several doors,
        open this page on more devices with the same account.
      </p>
    </div>
  );
}

function CheckInView({ event }: { event: OwnEventDetail }) {
  usePageTitle(`Check in for ${event.title}`);
  const now = useNow();
  const progress = useCheckInProgress(event.id);
  const isOpen = progress.data !== undefined && Date.parse(progress.data.opensAt) <= now;

  return (
    <>
      <header className="flex flex-col gap-3">
        <h1 className="heading-4 md:heading-3">Check people in</h1>
        <p className="body-3 text-ink-secondary">{event.title}</p>
        {progress.data && (
          <p className="body-1 tabular-nums">
            {formatNumber(progress.data.checkedInCount)} of{" "}
            {formatNumber(progress.data.ticketCount)} tickets used
          </p>
        )}
      </header>

      {progress.isError && !progress.data && (
        <FormMessage tone="error">{progress.error.message}</FormMessage>
      )}
      {progress.data && !isOpen && (
        <FormMessage tone="info">
          Check in opens on {formatDateTime(progress.data.opensAt, event.timeZone)}, 24 hours before
          the event. Until then, tickets can still be returned and sold to someone else.
        </FormMessage>
      )}
      {isOpen && <Door eventId={event.id} />}
    </>
  );
}

/** Where the organizer scans tickets at the entrance. */
export function CheckInPage() {
  const { id = "" } = useParams();

  return (
    <OrganizerPageFrame backTo={`/organizer/events/${id}`} backLabel="Back to the event">
      <OwnEventLoader id={id}>
        {(event) =>
          event.status === "PUBLISHED" ? (
            <CheckInView key={event.id} event={event} />
          ) : (
            <StateMessage
              icon={CalendarXIcon}
              title="This event is still a draft"
              description="Publish it first. People can then buy tickets, and you can check them in here."
              action={<ButtonLink to={`/organizer/events/${event.id}`}>Go to the draft</ButtonLink>}
            />
          )
        }
      </OwnEventLoader>
    </OrganizerPageFrame>
  );
}

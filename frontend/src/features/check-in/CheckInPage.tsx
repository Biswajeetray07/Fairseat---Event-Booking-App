import { CalendarXIcon } from "@phosphor-icons/react";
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
import { useCheckIn, useCheckInProgress } from "./check-in.hooks";
import { ManualEntry } from "./ManualEntry";
import { ScanResult } from "./ScanResult";

/** One ticket after the other: scan it, show the answer, and wait for a tap. */
function Door({ eventId }: { eventId: string }) {
  const checkIn = useCheckIn(eventId);
  const { data, error, variables } = checkIn;

  function check(code: string): void {
    checkIn.mutate({ code, checkInId: crypto.randomUUID() });
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6">
      {/* The answer covers the camera, which stays on for the next ticket */}
      <div className="grid *:[grid-area:1/1]">
        <CameraScanner isActive={checkIn.isIdle} onScan={check} />
        {!checkIn.isIdle && (
          <ScanResult
            answer={checkIn.isPending ? null : error ? { error } : data ? { ticket: data } : null}
            onNext={() => checkIn.reset()}
            // The same scan as before, in case the server did let them in
            onRetry={() => variables && checkIn.mutate(variables)}
          />
        )}
      </div>
      <ManualEntry disabled={!checkIn.isIdle} onSubmit={check} />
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
          Check in opens on {formatDateTime(progress.data.opensAt)}, 24 hours before the event.
          Until then, tickets can still be returned and sold to someone else.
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

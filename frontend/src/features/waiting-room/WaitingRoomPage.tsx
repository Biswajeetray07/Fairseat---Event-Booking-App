import { ArrowLeftIcon, UsersThreeIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { Container } from "../../components/ui/Container";
import { FormMessage } from "../../components/ui/FormMessage";
import { Skeleton } from "../../components/ui/Skeleton";
import { StateMessage } from "../../components/ui/StateMessage";
import { TextLink } from "../../components/ui/TextLink";
import { useNow } from "../../hooks/useNow";
import { usePageTitle } from "../../hooks/usePageTitle";
import { formatNumber } from "../../lib/format";
import type { EventDetail } from "../events/events.types";
import { useEvent } from "../events/useEvent";
import { describeRoom } from "./describe-room";
import { peopleAhead, statusAt } from "./turn";
import { useChangeWaitingRoom, useWaitingRoom, useWaitingRoomProgress } from "./waiting-room.hooks";
import type { WaitingRoomStatus } from "./waiting-room.types";

/** What the browser tab says, so people can wait in another one. */
function tabTitle(status: WaitingRoomStatus | undefined, ahead: number | null): string {
  if (status === "INVITED") return "It is your turn";
  if (status === "MISSED_TURN") return "You missed your turn";
  if (status === "WAITING" && ahead !== null) {
    return ahead === 0 ? "You are next" : `${formatNumber(ahead)} ahead of you`;
  }
  return "Waiting room";
}

/** Leaving cannot be undone, so it takes a second click. */
function LeaveButton({ isLeaving, onLeave }: { isLeaving: boolean; onLeave: () => void }) {
  const [isAsking, setIsAsking] = useState(false);

  if (!isAsking) {
    return (
      <Button variant="secondary" onClick={() => setIsAsking(true)}>
        Leave the line
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface-subtle p-4">
      <p className="body-2">Give up your place? You can only join again at the back.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={isLeaving} onClick={onLeave}>
          {isLeaving ? "Leaving" : "Yes, leave"}
        </Button>
        <Button variant="secondary" disabled={isLeaving} onClick={() => setIsAsking(false)}>
          Stay in line
        </Button>
      </div>
    </div>
  );
}

function PageSkeleton() {
  return (
    <div role="status" aria-label="Loading the waiting room" className="flex flex-col gap-3">
      <Skeleton className="h-5 w-32" />
      <Skeleton className="h-12 w-40" />
      <Skeleton className="h-6 w-full" />
      <Skeleton className="mt-6 h-10 w-full" />
    </div>
  );
}

function WaitingRoomContent({ event }: { event: EventDetail }) {
  const navigate = useNavigate();
  const now = useNow();
  const hasEnded = now >= Date.parse(event.startsAt);
  const progress = useWaitingRoomProgress(event.id, !hasEnded);
  const query = useWaitingRoom(event.id, { enabled: true, progress });
  const change = useChangeWaitingRoom(event.id);

  const room = query.data;
  const clockOffset = room ? Date.parse(room.serverTime) - query.dataUpdatedAt : 0;
  const serverNow = now + clockOffset;
  const status = room && statusAt(room, serverNow);
  const ahead = room ? peopleAhead(room, progress) : null;
  usePageTitle(tabTitle(status, ahead));

  if (hasEnded) {
    return (
      <StateMessage
        icon={UsersThreeIcon}
        title="This event has started"
        description="Its tickets are no longer on sale, so the waiting room is closed."
        action={<ButtonLink to="/events">Browse events</ButtonLink>}
      />
    );
  }
  if (!room || !status) {
    if (!query.isError) return <PageSkeleton />;
    return (
      <StateMessage
        role="alert"
        icon={WarningCircleIcon}
        title="The waiting room could not be loaded"
        description={query.error.message}
        action={
          <Button variant="secondary" onClick={() => void query.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  const isSoldOut = progress?.seats === "SOLD_OUT";
  const { figure, title, text } = describeRoom({ room, status, ahead, isSoldOut, serverNow });
  const hasPlace = status === "WAITING" || status === "INVITED" || status === "INSIDE";
  const canJoin = !hasPlace && !isSoldOut && serverNow >= Date.parse(room.opensAt);
  const eventPath = `/events/${event.id}`;

  return (
    <>
      <header className="flex flex-col gap-3">
        {figure && (
          <>
            <p className="caption-1 text-ink-secondary">{figure.label}</p>
            <p
              role={figure.isTimer ? "timer" : undefined}
              aria-label={figure.isTimer ? figure.label : undefined}
              className="heading-2 md:heading-1 tabular-nums"
            >
              {figure.value}
            </p>
          </>
        )}
        {/* Screen readers announce it when the turn comes */}
        <h1 aria-live="polite" className={figure ? "heading-5" : "heading-4"}>
          {title}
        </h1>
        <p className="body-3 text-ink-secondary">{text}</p>
      </header>

      {progress?.seats === "ALL_HELD" && status !== "INSIDE" && (
        <FormMessage tone="info">
          Every seat is being bought right now. Some may come back if they are not paid for within
          10 minutes, so it can be worth waiting.
        </FormMessage>
      )}
      {change.isError && <FormMessage tone="error">{change.error.message}</FormMessage>}

      <div className="flex flex-col gap-2">
        {canJoin && (
          <Button disabled={change.isPending} onClick={() => change.mutate("join")}>
            {change.isPending ? "Joining" : "Join the waiting room"}
          </Button>
        )}
        {status === "INVITED" && (
          <Button
            disabled={change.isPending}
            onClick={() => change.mutate("enter", { onSuccess: () => void navigate(eventPath) })}
          >
            {change.isPending && change.variables === "enter"
              ? "Coming in"
              : "Come in and pick your seats"}
          </Button>
        )}
        {status === "INSIDE" && <ButtonLink to={eventPath}>Pick your seats</ButtonLink>}
        {hasPlace && !isSoldOut && (
          <LeaveButton
            isLeaving={change.isPending && change.variables === "leave"}
            onLeave={() => change.mutate("leave")}
          />
        )}
        {(!hasPlace || (isSoldOut && status !== "INSIDE")) && (
          <ButtonLink to={eventPath} variant="secondary">
            Look at the event
          </ButtonLink>
        )}
        <p className="caption-2 text-ink-tertiary">
          There is one place for each account. Asking again or opening more tabs does not give you a
          better one.
        </p>
      </div>
    </>
  );
}

function NoLine({ eventId }: { eventId: string }) {
  usePageTitle("Waiting room");
  return (
    <StateMessage
      icon={UsersThreeIcon}
      title="There is no line for this event"
      description="You can pick your seats right away once ticket sales are open."
      action={<ButtonLink to={`/events/${eventId}`}>Go to the event</ButtonLink>}
    />
  );
}

function WaitingRoomLoader({ id }: { id: string }) {
  const event = useEvent(id);

  if (event.isPending) return <PageSkeleton />;
  if (event.isError) {
    return (
      <StateMessage
        role="alert"
        icon={WarningCircleIcon}
        title="The event could not be loaded"
        description={event.error.message}
        action={
          <Button variant="secondary" onClick={() => void event.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  const { data } = event;
  return (
    <>
      <TextLink to={`/events/${data.id}`} className="body-5 flex items-center gap-1 self-start">
        <ArrowLeftIcon size={16} aria-hidden="true" />
        {data.title}
      </TextLink>
      {data.waitingRoom ? <WaitingRoomContent event={data} /> : <NoLine eventId={data.id} />}
    </>
  );
}

/** Where buyers wait for their turn at an event that sells out fast. */
export function WaitingRoomPage() {
  const { id = "" } = useParams();

  return (
    <Container className="pt-16">
      <div className="mx-auto flex max-w-2xl flex-col gap-8">
        <WaitingRoomLoader key={id} id={id} />
      </div>
    </Container>
  );
}

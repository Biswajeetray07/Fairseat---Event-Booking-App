import { CalendarXIcon, WarningCircleIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/Button";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { Skeleton } from "../../components/ui/Skeleton";
import { StateMessage } from "../../components/ui/StateMessage";
import { ApiError } from "../../lib/api";
import { useOwnEvent } from "./organizer.hooks";
import type { OwnEventDetail } from "./organizer.types";

interface OwnEventLoaderProps {
  id: string;
  /** Draws the page once the event is there. */
  children: (event: OwnEventDetail) => ReactNode;
}

/** Loads one of the organizer's events, and shows what is going on until it has arrived. */
export function OwnEventLoader({ id, children }: OwnEventLoaderProps) {
  const event = useOwnEvent(id);

  if (event.isPending) {
    return (
      <div role="status" aria-label="Loading the event" className="flex flex-col gap-6">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  if (event.isError) {
    const isMissing = event.error instanceof ApiError && event.error.status === 404;
    return isMissing ? (
      <StateMessage
        icon={CalendarXIcon}
        title="This event does not exist"
        description="The link may be wrong, or the event may belong to another organizer."
        action={<ButtonLink to="/organizer">See your events</ButtonLink>}
      />
    ) : (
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

  return children(event.data);
}

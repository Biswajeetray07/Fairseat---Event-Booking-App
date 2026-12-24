import { LockIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { StateMessage } from "../../components/ui/StateMessage";
import { usePageTitle } from "../../hooks/usePageTitle";
import { formatCount, formatNumber } from "../../lib/format";
import { draftFrom } from "./event-form";
import { EventForm } from "./EventForm";
import { useUpdateEvent } from "./organizer.hooks";
import type { OwnEventDetail } from "./organizer.types";
import { OrganizerPageFrame } from "./OrganizerPageFrame";
import { OwnEventLoader } from "./OwnEventLoader";

function EditDraft({ event }: { event: OwnEventDetail }) {
  const navigate = useNavigate();
  const update = useUpdateEvent(event.id);
  const [initial] = useState(() => draftFrom(event));
  const eventPath = `/organizer/events/${event.id}`;

  if (event.status === "PUBLISHED") {
    return (
      <StateMessage
        icon={LockIcon}
        title="A published event can no longer be changed"
        description="Buyers may already hold seats for it, so its details, seats and prices stay as they are."
        action={<ButtonLink to={eventPath}>Back to the event</ButtonLink>}
      />
    );
  }

  return (
    <>
      <header className="flex flex-col gap-3">
        <h1 className="heading-4">Change your draft</h1>
        <p className="body-3 text-ink-secondary">
          Nobody else can see this event until you publish it.
        </p>
      </header>
      <EventForm
        initial={initial}
        currentLayout={`${formatCount(event.priceTiers.length, "price tier")} and ${formatNumber(event.seatCount)} seats`}
        submitLabel="Save changes"
        savingLabel="Saving your changes"
        isSaving={update.isPending}
        error={update.error}
        onSubmit={(input) => update.mutate(input, { onSuccess: () => void navigate(eventPath) })}
      />
    </>
  );
}

export function EditEventPage() {
  const { id = "" } = useParams();
  usePageTitle("Change your draft");

  return (
    <OrganizerPageFrame backTo={`/organizer/events/${id}`} backLabel="Back to the event">
      <OwnEventLoader id={id}>
        {(event) => <EditDraft key={event.id} event={event} />}
      </OwnEventLoader>
    </OrganizerPageFrame>
  );
}

import { useState } from "react";
import { useNavigate } from "react-router";
import { usePageTitle } from "../../hooks/usePageTitle";
import { emptyDraft } from "./event-form";
import { EventForm } from "./EventForm";
import { useCreateEvent } from "./organizer.hooks";
import { OrganizerPageFrame } from "./OrganizerPageFrame";

export function CreateEventPage() {
  usePageTitle("Create an event");
  const navigate = useNavigate();
  const create = useCreateEvent();
  const [initial] = useState(emptyDraft);

  return (
    <OrganizerPageFrame backTo="/organizer" backLabel="My events">
      <header className="flex flex-col gap-3">
        <h1 className="heading-4">Create an event</h1>
        <p className="body-3 text-ink-secondary">
          It is saved as a draft that only you can see. You can change a draft as often as you like,
          and publish it when it is ready.
        </p>
      </header>
      <EventForm
        initial={initial}
        submitLabel="Save as a draft"
        savingLabel="Saving your draft"
        isSaving={create.isPending}
        error={create.error}
        onSubmit={(input) =>
          create.mutate(input, {
            onSuccess: (event) => void navigate(`/organizer/events/${event.id}`),
          })
        }
      />
    </OrganizerPageFrame>
  );
}

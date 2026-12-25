import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { usePageTitle } from "../../hooks/usePageTitle";
import { useSession } from "../auth/auth.hooks";
import { emptyDraft, type EventDraft } from "./event-form";
import { EventForm } from "./EventForm";
import { useCreateEvent } from "./organizer.hooks";
import { OrganizerPageFrame } from "./OrganizerPageFrame";
import { clearSavedDraft, loadSavedDraft, saveDraft } from "./saved-draft";

function CreateEvent({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const create = useCreateEvent();
  const [{ initial, isRestored }, setStart] = useState(() => {
    const saved = loadSavedDraft(userId);
    return { initial: saved ?? emptyDraft(), isRestored: saved !== null };
  });
  const remember = useCallback((draft: EventDraft) => saveDraft(userId, draft), [userId]);

  function startOver(): void {
    clearSavedDraft(userId);
    create.reset();
    setStart({ initial: emptyDraft(), isRestored: false });
  }

  return (
    <>
      {isRestored && (
        <div className="flex flex-col items-start gap-3">
          <FormMessage tone="info">
            We kept what you typed here before. Go on with it, or start with an empty form.
          </FormMessage>
          <Button variant="secondary" size="sm" disabled={create.isPending} onClick={startOver}>
            Start over
          </Button>
        </div>
      )}
      <EventForm
        // An empty form is a new one
        key={initial.tiers[0].key}
        initial={initial}
        submitLabel="Save as a draft"
        savingLabel="Saving your draft"
        isSaving={create.isPending}
        error={create.error}
        onChange={remember}
        onSubmit={(input) =>
          create.mutate(input, {
            onSuccess: (event) => {
              clearSavedDraft(userId);
              void navigate(`/organizer/events/${event.id}`);
            },
          })
        }
      />
    </>
  );
}

export function CreateEventPage() {
  usePageTitle("Create an event");
  const { user } = useSession();

  return (
    <OrganizerPageFrame backTo="/organizer" backLabel="My events">
      <header className="flex flex-col gap-3">
        <h1 className="heading-4">Create an event</h1>
        <p className="body-3 text-ink-secondary">
          It is saved as a draft that only you can see. You can change a draft as often as you like,
          and publish it when it is ready.
        </p>
      </header>
      {user && <CreateEvent key={user.id} userId={user.id} />}
    </OrganizerPageFrame>
  );
}

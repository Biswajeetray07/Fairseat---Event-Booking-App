import { ButtonLink } from "../../components/ui/ButtonLink";
import { ConfirmButton } from "../../components/ui/ConfirmButton";
import { FormMessage } from "../../components/ui/FormMessage";
import { errorMessage } from "../../lib/api-errors";
import type { CurrentUser } from "../auth/auth.types";
import { useBecomeOrganizer } from "./account.hooks";
import { AccountSection } from "./AccountSection";

/** Lets a buyer become an organizer. It only goes one way, so it asks before it does it. */
export function OrganizerSection({ user }: { user: CurrentUser }) {
  const becomeOrganizer = useBecomeOrganizer();

  if (user.role === "ORGANIZER") {
    return (
      <AccountSection
        id="organizer"
        title="Organize events"
        description="Your account can create events and sell seats. You can still buy tickets, as before."
      >
        {becomeOrganizer.isSuccess && (
          <FormMessage tone="success">You are now an organizer.</FormMessage>
        )}
        <div className="flex flex-wrap gap-2">
          <ButtonLink to="/organizer/events/new">Create an event</ButtonLink>
          <ButtonLink to="/organizer" variant="secondary">
            See my events
          </ButtonLink>
        </div>
      </AccountSection>
    );
  }

  return (
    <AccountSection
      id="organizer"
      title="Organize events"
      description="Your account is for buying tickets. As an organizer you can also create events, sell seats and check people in at the door."
    >
      {becomeOrganizer.isError && (
        <FormMessage tone="error">{errorMessage(becomeOrganizer.error)}</FormMessage>
      )}
      <div className="flex">
        <ConfirmButton
          label="Become an organizer"
          question="Change your account? You keep your bookings and tickets, and you can still buy more. An organizer account cannot be turned back into a buyer account."
          confirmLabel="Yes, become an organizer"
          cancelLabel="Not now"
          busyLabel="Changing your account"
          isBusy={becomeOrganizer.isPending}
          onConfirm={() => becomeOrganizer.mutate()}
        />
      </div>
    </AccountSection>
  );
}

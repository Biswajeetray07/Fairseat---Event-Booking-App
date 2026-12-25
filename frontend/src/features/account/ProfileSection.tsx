import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { TextField } from "../../components/ui/TextField";
import { errorMessage } from "../../lib/api-errors";
import type { CurrentUser } from "../auth/auth.types";
import { nameError } from "../auth/auth.validation";
import { useUpdateName } from "./account.hooks";
import { AccountSection } from "./AccountSection";

export function ProfileSection({ user }: { user: CurrentUser }) {
  const updateName = useUpdateName();
  const [name, setName] = useState(user.name ?? "");
  const [error, setError] = useState<string>();
  const isUnchanged = name.trim() === (user.name ?? "");

  function submit(): void {
    const found = nameError(name);
    setError(found);
    if (!found) updateName.mutate(name.trim() || null);
  }

  return (
    <AccountSection title="Profile" description="Who you are on FairSeat.">
      <dl className="grid gap-2 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1 rounded-xl bg-surface-subtle p-3">
          <dt className="caption-5 text-ink-tertiary">Email</dt>
          <dd className="body-5 break-words">{user.email}</dd>
        </div>
        <div className="flex flex-col gap-1 rounded-xl bg-surface-subtle p-3">
          <dt className="caption-5 text-ink-tertiary">Account type</dt>
          <dd className="body-5">{user.role === "ORGANIZER" ? "Organizer" : "Buyer"}</dd>
        </div>
      </dl>

      <form
        noValidate
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {updateName.isError && (
          <FormMessage tone="error">{errorMessage(updateName.error)}</FormMessage>
        )}
        {updateName.isSuccess && <FormMessage tone="success">Your name is saved.</FormMessage>}

        <TextField
          label="Name"
          name="name"
          autoComplete="name"
          hint={
            user.role === "ORGANIZER"
              ? "Optional. We use it to greet you in emails, and buyers see it on the pages of your events."
              : "Optional. We use it to greet you in emails."
          }
          value={name}
          error={error}
          onChange={(event) => {
            setName(event.target.value);
            // The message was about the name from before
            if (!updateName.isPending) updateName.reset();
          }}
        />
        <Button
          type="submit"
          variant="secondary"
          className="self-start"
          disabled={isUnchanged || updateName.isPending}
        >
          {updateName.isPending ? "Saving" : "Save name"}
        </Button>
      </form>
    </AccountSection>
  );
}

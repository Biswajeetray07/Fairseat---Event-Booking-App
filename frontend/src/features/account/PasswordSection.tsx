import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { PasswordField } from "../../components/ui/PasswordField";
import { errorMessage } from "../../lib/api-errors";
import type { CurrentUser } from "../auth/auth.types";
import { hasErrors, newPasswordError, type FieldErrors } from "../auth/auth.validation";
import { useChangePassword } from "./account.hooks";
import { AccountSection } from "./AccountSection";

export function PasswordSection({ user }: { user: CurrentUser }) {
  const change = useChangePassword(user.email);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [errors, setErrors] = useState<FieldErrors<"current" | "next">>({});

  function submit(): void {
    const found = {
      current: current === "" ? "Enter the password you use now" : undefined,
      next:
        newPasswordError(next) ??
        (next === current ? "Choose a password that is different from the old one" : undefined),
    };
    setErrors(found);
    if (hasErrors(found)) return;

    change.mutate(
      { currentPassword: current, newPassword: next },
      {
        onSuccess: () => {
          setCurrent("");
          setNext("");
        },
      },
    );
  }

  return (
    <AccountSection
      title="Password"
      description="Changing it signs you out on every other device. You stay signed in here."
    >
      <form
        noValidate
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {change.isError && <FormMessage tone="error">{errorMessage(change.error)}</FormMessage>}
        {change.isSuccess && <FormMessage tone="success">Your password is changed.</FormMessage>}

        <div className="flex flex-col gap-4">
          {/* Tells password managers which account the new password is for */}
          <input
            type="text"
            name="username"
            autoComplete="username"
            value={user.email}
            readOnly
            hidden
          />
          <PasswordField
            label="Current password"
            name="current-password"
            autoComplete="current-password"
            value={current}
            error={errors.current}
            onChange={(event) => setCurrent(event.target.value)}
          />
          <PasswordField
            label="New password"
            name="new-password"
            autoComplete="new-password"
            hint="At least 8 characters."
            value={next}
            error={errors.next}
            onChange={(event) => setNext(event.target.value)}
          />
        </div>
        <Button
          type="submit"
          variant="secondary"
          className="self-start"
          disabled={change.isPending}
        >
          {change.isPending ? "Changing your password" : "Change password"}
        </Button>
      </form>
    </AccountSection>
  );
}

import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { PasswordField } from "../../components/ui/PasswordField";
import { TextField } from "../../components/ui/TextField";
import { TextLink } from "../../components/ui/TextLink";
import { usePageTitle } from "../../hooks/usePageTitle";
import { ApiError } from "../../lib/api";
import { errorMessage, serverFieldErrors } from "../../lib/api-errors";
import { AccountTypeField } from "./AccountTypeField";
import { useSignUp } from "./auth.hooks";
import type { AccountType } from "./auth.types";
import {
  emailError,
  hasErrors,
  nameError,
  newPasswordError,
  type FieldErrors,
} from "./auth.validation";
import { AuthPage } from "./AuthPage";
import { savePendingSignUp } from "./pending-sign-up";

type Field = "name" | "email" | "password";

const EMAIL_TAKEN = "This email already has an account. Sign in instead.";

export function SignUpPage() {
  usePageTitle("Create an account");
  const { state } = useLocation();
  const navigate = useNavigate();
  const signUp = useSignUp();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<AccountType>("BUYER");
  const [errors, setErrors] = useState<FieldErrors<Field>>({});

  function submit(): void {
    const found = {
      name: nameError(name),
      email: emailError(email),
      password: newPasswordError(password),
    };
    setErrors(found);
    if (hasErrors(found)) return;

    signUp.mutate(
      { email: email.trim(), password, role, name: name.trim() || undefined },
      {
        onSuccess: (started) => {
          const now = Date.now();
          savePendingSignUp({
            registrationToken: started.registrationToken,
            email: started.email,
            codeExpiresAt: now + started.codeExpiresInSeconds * 1000,
            resendAvailableAt: now + started.resendAvailableInSeconds * 1000,
          });
          void navigate("/sign-up/verify", { state });
        },
        onError: (error) => {
          const isTaken = error instanceof ApiError && error.status === 409;
          setErrors(isTaken ? { email: EMAIL_TAKEN } : serverFieldErrors(error));
        },
      },
    );
  }

  // Errors that belong to one field are shown at that field instead
  const formError = signUp.isError && !hasErrors(errors) ? errorMessage(signUp.error) : undefined;

  return (
    <AuthPage
      title="Create an account"
      description="It takes a minute. We email you a 6 digit code to confirm your address."
      footer={
        <p>
          Already have an account?{" "}
          <TextLink to="/sign-in" state={state}>
            Sign in
          </TextLink>
        </p>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {formError && <FormMessage tone="error">{formError}</FormMessage>}

        <div className="flex flex-col gap-4">
          <AccountTypeField value={role} onChange={setRole} />
          <TextField
            label="Name"
            name="name"
            autoComplete="name"
            hint={
              role === "ORGANIZER"
                ? "Optional. We use it to greet you in emails, and buyers see it on the pages of your events."
                : "Optional. We use it to greet you in emails."
            }
            value={name}
            error={errors.name}
            onChange={(event) => setName(event.target.value)}
          />
          <TextField
            label="Email"
            type="email"
            name="email"
            autoComplete="email"
            value={email}
            error={errors.email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <PasswordField
            label="Password"
            name="password"
            autoComplete="new-password"
            hint="At least 8 characters."
            value={password}
            error={errors.password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        <Button type="submit" disabled={signUp.isPending}>
          {signUp.isPending ? "Sending your code" : "Create account"}
        </Button>
      </form>
    </AuthPage>
  );
}

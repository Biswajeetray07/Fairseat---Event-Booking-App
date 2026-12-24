import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { PasswordField } from "../../components/ui/PasswordField";
import { TextField } from "../../components/ui/TextField";
import { TextLink } from "../../components/ui/TextLink";
import { usePageTitle } from "../../hooks/usePageTitle";
import { errorMessage } from "../../lib/api-errors";
import { useResetPassword } from "./auth.hooks";
import { emailFrom } from "./auth.navigation";
import {
  codeError,
  emailError,
  hasErrors,
  newPasswordError,
  onlyDigits,
  type FieldErrors,
} from "./auth.validation";
import { AuthPage } from "./AuthPage";

const PASSWORD_CHANGED = "Your password is changed. Sign in with the new one.";

export function ResetPasswordPage() {
  usePageTitle("Choose a new password");
  const { state } = useLocation();
  const navigate = useNavigate();
  const reset = useResetPassword();
  const [email, setEmail] = useState(() => emailFrom(state));
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors<"email" | "code" | "password">>({});

  function submit(): void {
    const found = {
      email: emailError(email),
      code: codeError(code),
      password: newPasswordError(password),
    };
    setErrors(found);
    if (hasErrors(found)) return;

    reset.mutate(
      { email: email.trim(), otp: code, newPassword: password },
      { onSuccess: () => void navigate("/sign-in", { state: { notice: PASSWORD_CHANGED } }) },
    );
  }

  return (
    <AuthPage
      title="Choose a new password"
      description="If that email has an account, a 6 digit code is on its way. It works for 10 minutes."
      footer={
        <p>
          No email after a minute?{" "}
          <TextLink to="/forgot-password" state={{ email: email.trim() }}>
            Send the code again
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
        {reset.isError && <FormMessage tone="error">{errorMessage(reset.error)}</FormMessage>}

        <div className="flex flex-col gap-4">
          <TextField
            label="Email"
            type="email"
            name="email"
            autoComplete="email"
            value={email}
            error={errors.email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <TextField
            label="Code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            className="tabular-nums"
            value={code}
            error={errors.code}
            onChange={(event) => setCode(onlyDigits(event.target.value))}
          />
          <PasswordField
            label="New password"
            name="password"
            autoComplete="new-password"
            hint="At least 8 characters. You will be signed out on every device."
            value={password}
            error={errors.password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        <Button type="submit" disabled={reset.isPending}>
          {reset.isPending ? "Changing your password" : "Change password"}
        </Button>
      </form>
    </AuthPage>
  );
}

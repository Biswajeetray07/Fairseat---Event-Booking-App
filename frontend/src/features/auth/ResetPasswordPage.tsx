import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { PasswordField } from "../../components/ui/PasswordField";
import { TextField } from "../../components/ui/TextField";
import { TextLink } from "../../components/ui/TextLink";
import { usePageTitle } from "../../hooks/usePageTitle";
import { errorMessage } from "../../lib/api-errors";
import { useResetPassword } from "./auth.hooks";
import { emailFrom, resetTokenFrom } from "./auth.navigation";
import {
  codeError,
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
  const email = emailFrom(state);
  const resetToken = resetTokenFrom(state);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors<"code" | "password">>({});

  // The code only works in the browser that asked for it
  if (!resetToken) return <Navigate to="/forgot-password" replace state={state} />;

  function submit(resetToken: string): void {
    const found = {
      code: codeError(code),
      password: newPasswordError(password),
    };
    setErrors(found);
    if (hasErrors(found)) return;

    reset.mutate(
      { resetToken, otp: code, newPassword: password },
      {
        onSuccess: () =>
          void navigate("/sign-in", {
            state: { ...state, resetToken: undefined, notice: PASSWORD_CHANGED },
          }),
      },
    );
  }

  return (
    <AuthPage
      title="Choose a new password"
      description={
        <>
          If <span className="font-medium text-ink">{email}</span> has an account, a 6 digit code is
          on its way. It works for 10 minutes. If you get more than one email, use the newest code.
        </>
      }
      footer={
        <p>
          No email after a minute?{" "}
          <TextLink to="/forgot-password" state={{ ...state, resetToken: undefined }}>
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
          submit(resetToken);
        }}
      >
        {reset.isError && <FormMessage tone="error">{errorMessage(reset.error)}</FormMessage>}

        <div className="flex flex-col gap-4">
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

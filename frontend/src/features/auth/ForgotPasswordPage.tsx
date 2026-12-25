import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { TextField } from "../../components/ui/TextField";
import { TextLink } from "../../components/ui/TextLink";
import { usePageTitle } from "../../hooks/usePageTitle";
import { errorMessage } from "../../lib/api-errors";
import { useRequestPasswordReset } from "./auth.hooks";
import { emailFrom } from "./auth.navigation";
import { emailError } from "./auth.validation";
import { AuthPage } from "./AuthPage";

export function ForgotPasswordPage() {
  usePageTitle("Reset your password");
  const { state } = useLocation();
  const navigate = useNavigate();
  const request = useRequestPasswordReset();
  const [email, setEmail] = useState(() => emailFrom(state));
  const [emailProblem, setEmailProblem] = useState<string>();

  function submit(): void {
    const problem = emailError(email);
    setEmailProblem(problem);
    if (problem) return;

    const address = email.trim();
    request.mutate(address, {
      onSuccess: ({ resetToken }) =>
        void navigate("/reset-password", { state: { ...state, email: address, resetToken } }),
    });
  }

  return (
    <AuthPage
      title="Reset your password"
      description="Tell us the email of your account, and we will send it a 6 digit code."
      footer={
        <p>
          Remembered it?{" "}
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
        {request.isError && <FormMessage tone="error">{errorMessage(request.error)}</FormMessage>}

        <TextField
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          error={emailProblem}
          onChange={(event) => setEmail(event.target.value)}
        />

        <Button type="submit" disabled={request.isPending}>
          {request.isPending ? "Sending your code" : "Email me a code"}
        </Button>
      </form>
    </AuthPage>
  );
}

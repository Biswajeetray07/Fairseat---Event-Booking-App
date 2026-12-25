import { useState } from "react";
import { Navigate, useLocation } from "react-router";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { TextField } from "../../components/ui/TextField";
import { TextLink } from "../../components/ui/TextLink";
import { useNow } from "../../hooks/useNow";
import { usePageTitle } from "../../hooks/usePageTitle";
import { formatCountdown } from "../../lib/format";
import { errorMessage } from "../../lib/api-errors";
import { useConfirmEmail, useResendCode } from "./auth.hooks";
import { codeError, onlyDigits } from "./auth.validation";
import { AuthPage } from "./AuthPage";
import { loadPendingSignUp, savePendingSignUp } from "./pending-sign-up";

const CONFIRM_ERRORS = {
  404: "This sign up has expired or is already finished. Try to sign in. If that does not work, start again.",
  409: "This email already has an account. Sign in instead.",
};

const RESEND_ERRORS = { 404: CONFIRM_ERRORS[404] };

export function ConfirmEmailPage() {
  usePageTitle("Confirm your email");
  const { state } = useLocation();
  // The times below were noted down with this device's clock
  const now = useNow(Date.now);
  const confirm = useConfirmEmail();
  const resend = useResendCode();
  const [pending, setPending] = useState(loadPendingSignUp);
  const [code, setCode] = useState("");
  const [codeProblem, setCodeProblem] = useState<string>();

  // Someone who opens this page without having started a sign up
  if (!pending) return <Navigate to="/sign-up" replace state={state} />;

  const { registrationToken, email, codeExpiresAt, resendAvailableAt } = pending;
  const isCodeExpired = codeExpiresAt <= now;
  const canResend = resendAvailableAt <= now && !resend.isPending;

  function submit(): void {
    const problem = codeError(code);
    setCodeProblem(problem);
    resend.reset();
    // Once the account exists and is signed in, GuestOnly moves the visitor on
    if (!problem) confirm.mutate({ registrationToken, code });
  }

  function sendNewCode(): void {
    confirm.reset();
    resend.mutate(registrationToken, {
      onSuccess: (timers) => {
        const sentAt = Date.now();
        const updated = {
          registrationToken,
          email,
          codeExpiresAt: sentAt + timers.codeExpiresInSeconds * 1000,
          resendAvailableAt: sentAt + timers.resendAvailableInSeconds * 1000,
        };
        savePendingSignUp(updated);
        setPending(updated);
        setCode("");
        setCodeProblem(undefined);
      },
    });
  }

  return (
    <AuthPage
      title="Confirm your email"
      description={
        <>
          We sent a 6 digit code to <span className="font-medium text-ink">{email}</span>. Enter it
          below to create your account.
        </>
      }
      footer={
        <>
          <p>
            Wrong address?{" "}
            <TextLink to="/sign-up" state={state}>
              Start again
            </TextLink>
          </p>
          <p>
            Already have an account?{" "}
            <TextLink to="/sign-in" state={state}>
              Sign in
            </TextLink>
          </p>
        </>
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
        {confirm.isError && (
          <FormMessage tone="error">{errorMessage(confirm.error, CONFIRM_ERRORS)}</FormMessage>
        )}
        {resend.isError && (
          <FormMessage tone="error">{errorMessage(resend.error, RESEND_ERRORS)}</FormMessage>
        )}
        {resend.isSuccess && (
          <FormMessage tone="info">A new code is on its way to {email}.</FormMessage>
        )}

        <TextField
          label="Code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          className="tabular-nums"
          hint={
            isCodeExpired
              ? "This code has expired. Send a new one below."
              : `This code works for another ${formatCountdown(codeExpiresAt - now)}.`
          }
          value={code}
          error={codeProblem}
          onChange={(event) => setCode(onlyDigits(event.target.value))}
        />

        <div className="flex flex-col gap-2">
          <Button type="submit" disabled={confirm.isPending}>
            {confirm.isPending ? "Creating your account" : "Confirm and create account"}
          </Button>
          <Button variant="secondary" disabled={!canResend} onClick={sendNewCode}>
            {resendAvailableAt > now
              ? `Send a new code in ${formatCountdown(resendAvailableAt - now)}`
              : resend.isPending
                ? "Sending a new code"
                : "Send a new code"}
          </Button>
        </div>
      </form>
    </AuthPage>
  );
}

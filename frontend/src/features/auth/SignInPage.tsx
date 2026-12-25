import { useState } from "react";
import { useLocation } from "react-router";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { PasswordField } from "../../components/ui/PasswordField";
import { TextField } from "../../components/ui/TextField";
import { TextLink } from "../../components/ui/TextLink";
import { usePageTitle } from "../../hooks/usePageTitle";
import { errorMessage } from "../../lib/api-errors";
import { useSignIn } from "./auth.hooks";
import { noticeFrom } from "./auth.navigation";
import { emailError, hasErrors, type FieldErrors } from "./auth.validation";
import { AuthPage } from "./AuthPage";

export function SignInPage() {
  usePageTitle("Sign in");
  const { state } = useLocation();
  const signIn = useSignIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors<"email" | "password">>({});
  const notice = noticeFrom(state);

  function submit(): void {
    const found = {
      email: emailError(email),
      password: password === "" ? "Enter your password" : undefined,
    };
    setErrors(found);
    // Once signed in, GuestOnly moves the visitor on
    if (!hasErrors(found)) signIn.mutate({ email: email.trim(), password });
  }

  return (
    <AuthPage
      title="Sign in"
      description="Welcome back. Sign in to hold seats and see your tickets."
      footer={
        <p>
          New to FairSeat?{" "}
          <TextLink to="/sign-up" state={state}>
            Create an account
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
        {signIn.isError ? (
          <FormMessage tone="error">
            {errorMessage(signIn.error, { 401: "The email or password is not correct." })}
          </FormMessage>
        ) : (
          notice && <FormMessage tone="success">{notice}</FormMessage>
        )}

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
          <PasswordField
            label="Password"
            name="password"
            autoComplete="current-password"
            value={password}
            error={errors.password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <p className="body-6">
            <TextLink
              to="/forgot-password"
              state={{ ...state, notice: undefined, email: email.trim() }}
            >
              Forgot your password?
            </TextLink>
          </p>
        </div>

        <Button type="submit" disabled={signIn.isPending}>
          {signIn.isPending ? "Signing in" : "Sign in"}
        </Button>
      </form>
    </AuthPage>
  );
}

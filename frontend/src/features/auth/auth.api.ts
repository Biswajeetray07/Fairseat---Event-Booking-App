import { api } from "../../lib/api";
import type {
  CodeTimers,
  CurrentUser,
  ResetPasswordInput,
  SignInInput,
  SignUpInput,
  SignUpStarted,
} from "./auth.types";

/** Signing in also sets the cookie that keeps the visitor signed in. */
interface SignedIn {
  accessToken: string;
}

export function signIn(input: SignInInput): Promise<SignedIn> {
  return api("/api/auth/login", { method: "POST", body: input });
}

/** Emails a 6 digit code. The account is created when that code is confirmed. */
export function signUp(input: SignUpInput): Promise<SignUpStarted> {
  return api("/api/auth/register", { method: "POST", body: input });
}

export function confirmEmail(registrationToken: string, otp: string): Promise<SignedIn> {
  return api("/api/auth/verify", { method: "POST", body: { registrationToken, otp } });
}

export function resendCode(registrationToken: string): Promise<CodeTimers> {
  return api("/api/auth/resend-verification", { method: "POST", body: { registrationToken } });
}

export function signOut(): Promise<unknown> {
  return api("/api/auth/logout", { method: "POST" });
}

/** Always succeeds, so nobody can find out whether an email has an account. */
export function requestPasswordReset(email: string): Promise<unknown> {
  return api("/api/auth/forgot-password", { method: "POST", body: { email } });
}

/** Also signs the account out on every device. */
export function resetPassword(input: ResetPasswordInput): Promise<unknown> {
  return api("/api/auth/reset-password", { method: "POST", body: input });
}

export function fetchCurrentUser(): Promise<CurrentUser> {
  return api("/api/users/me", { auth: true });
}

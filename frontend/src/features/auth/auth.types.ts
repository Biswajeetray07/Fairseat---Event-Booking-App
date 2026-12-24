export type AccountType = "BUYER" | "ORGANIZER";

/** The signed-in user, as GET /api/users/me returns it. */
export interface CurrentUser {
  id: string;
  email: string;
  name: string | null;
  role: AccountType;
}

export interface SignInInput {
  email: string;
  password: string;
}

export interface SignUpInput extends SignInInput {
  name?: string;
  role: AccountType;
}

/** How long the emailed code works, and how soon a new one can be asked for. */
export interface CodeTimers {
  codeExpiresInSeconds: number;
  resendAvailableInSeconds: number;
}

export interface SignUpStarted extends CodeTimers {
  /** Identifies this sign up when the code is checked. No account exists until then. */
  registrationToken: string;
  email: string;
}

export interface ResetPasswordInput {
  email: string;
  otp: string;
  newPassword: string;
}

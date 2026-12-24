// A sign up that is waiting for its emailed code. It is kept in the browser tab, so the visitor
// can refresh the page or come back from their inbox without starting again.

export interface PendingSignUp {
  registrationToken: string;
  email: string;
  /** Both times are in milliseconds, on this device's clock. */
  codeExpiresAt: number;
  resendAvailableAt: number;
}

const STORAGE_KEY = "fairseat.pending-sign-up";

function isPendingSignUp(value: unknown): value is PendingSignUp {
  if (typeof value !== "object" || value === null) return false;
  const { registrationToken, email, codeExpiresAt, resendAvailableAt } = value as Record<
    string,
    unknown
  >;
  return (
    typeof registrationToken === "string" &&
    typeof email === "string" &&
    typeof codeExpiresAt === "number" &&
    typeof resendAvailableAt === "number"
  );
}

export function savePendingSignUp(signUp: PendingSignUp): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(signUp));
}

export function loadPendingSignUp(): PendingSignUp | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");
    return isPendingSignUp(value) ? value : null;
  } catch {
    return null;
  }
}

export function clearPendingSignUp(): void {
  sessionStorage.removeItem(STORAGE_KEY);
}

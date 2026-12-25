// The same rules as the API, checked in the browser first so mistakes show up at once.

export type FieldErrors<Field extends string> = Partial<Record<Field, string>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The server's password hashing reads at most this many bytes. */
const MAX_PASSWORD_BYTES = 72;

export function emailError(email: string): string | undefined {
  if (email.trim() === "") return "Enter your email address";
  if (!EMAIL.test(email.trim())) return "This does not look like an email address";
}

export function newPasswordError(password: string): string | undefined {
  if (password.length < 8) return "Use at least 8 characters";
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) {
    return "This password is too long. Use a shorter one.";
  }
}

/** The name is optional. */
export function nameError(name: string): string | undefined {
  const length = name.trim().length;
  if (length === 1) return "Use at least 2 characters";
  if (length > 50) return "Use at most 50 characters";
  if (name.includes("://")) return "Leave out the link";
}

export function codeError(code: string): string | undefined {
  if (!/^\d{6}$/.test(code)) return "Enter the 6 digit code from the email";
}

export function hasErrors(errors: FieldErrors<string>): boolean {
  return Object.values(errors).some(Boolean);
}

/** Keeps only digits, so a code pasted with spaces still works. */
export function onlyDigits(value: string): string {
  return value.replace(/\D/g, "").slice(0, 6);
}

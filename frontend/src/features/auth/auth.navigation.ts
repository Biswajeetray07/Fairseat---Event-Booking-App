import type { Location } from "react-router";

// What the auth pages pass to each other through the browser's history. It survives a refresh.

interface AuthLocationState {
  /** Where the visitor wanted to go when they were asked to sign in. */
  from?: string;
  /** A message to show on the next page. */
  notice?: string;
  email?: string;
  /** For the page where the emailed code is entered. */
  resetToken?: string;
}

const DEFAULT_PATH = "/events";

function read(state: unknown): AuthLocationState {
  return typeof state === "object" && state !== null ? (state as AuthLocationState) : {};
}

/** The part after "#" matters too: the link to a shared ticket has its secret there. */
export function pathOf({ pathname, search, hash }: Location): string {
  return pathname + search + hash;
}

/** Where to go after signing in. Only paths inside this site are accepted. */
export function returnPath(state: unknown): string {
  const { from } = read(state);
  return typeof from === "string" && from.startsWith("/") && !from.startsWith("//")
    ? from
    : DEFAULT_PATH;
}

export function noticeFrom(state: unknown): string | undefined {
  const { notice } = read(state);
  return typeof notice === "string" ? notice : undefined;
}

export function emailFrom(state: unknown): string {
  const { email } = read(state);
  return typeof email === "string" ? email : "";
}

export function resetTokenFrom(state: unknown): string | undefined {
  const { resetToken } = read(state);
  return typeof resetToken === "string" ? resetToken : undefined;
}

const AUTH_PATHS = ["/sign-in", "/sign-up", "/forgot-password", "/reset-password"];

export function isAuthPath(pathname: string): boolean {
  return AUTH_PATHS.some((path) => pathname.startsWith(path));
}

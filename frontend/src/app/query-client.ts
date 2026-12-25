import { QueryClient } from "@tanstack/react-query";
import { endSession, followOtherTabs } from "../features/auth/session";
import { ApiError, onAccountChange, onSessionEnd } from "../lib/api";

/** A status like 404 or 409 is the server's answer, and asking again would not change it. */
function isRefusal(error: Error): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => failureCount < 2 && !isRefusal(error),
    },
  },
});

// The server can end a sign in, for example after a password reset on another device
onSessionEnd(() => endSession(queryClient));

// Starting from scratch is the only sure way to show nothing of the account from before
onAccountChange(() => window.location.reload());
followOtherTabs(queryClient);

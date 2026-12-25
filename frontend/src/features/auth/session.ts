import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { ApiError, setAccessToken } from "../../lib/api";
import { fetchCurrentUser } from "./auth.api";
import type { CurrentUser, SignedIn } from "./auth.types";

// Who is signed in. The answer is kept in the query cache, so every part of the app that asks
// gets the same one, and all of them update together.

/**
 * A note in the browser with the ID of the account that is signed in here. Without it, every visit
 * would have to ask the server for a sign in that is not there. The other tabs also notice when it
 * changes.
 */
const HINT_KEY = "fairseat.signed-in";

function hasSignedInBefore(): boolean {
  return localStorage.getItem(HINT_KEY) !== null;
}

/** The user, or null if nobody is signed in. */
async function loadSession(): Promise<CurrentUser | null> {
  try {
    return await fetchCurrentUser();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

/** The server is away or too busy, so we do not know yet whether the visitor is signed in. */
function gotNoAnswer(error: Error): boolean {
  return (
    error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500)
  );
}

export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: loadSession,
  // It only changes when someone signs in or out, and then we update it ourselves
  staleTime: Infinity,
  // Keeps asking, because "Sign in" would be wrong for someone who is signed in
  retry: (_failureCount, error) => gotNoAnswer(error),
  retryDelay: (failureCount) => Math.min(1_000 * 2 ** failureCount, 15_000),
  // A first-time visitor is known to be signed out, without asking the server
  initialData: () => (hasSignedInBefore() ? undefined : null),
});

/** Call this after the server has accepted a sign in. Loads the user's details. */
export async function startSession(
  queryClient: QueryClient,
  { accessToken, user }: SignedIn,
): Promise<void> {
  setAccessToken(accessToken, user.id);
  localStorage.setItem(HINT_KEY, user.id);
  await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0, retry: 2 });
}

/** All tabs share one cookie, so signing in or out in one of them counts for all of them. */
export function followOtherTabs(queryClient: QueryClient): void {
  // Browsers only send this event to the other tabs, not to the one that made the change
  window.addEventListener("storage", ({ key }) => {
    // Without a key, everything was deleted at once
    if (key !== null && key !== HINT_KEY) return;

    const signedInId = localStorage.getItem(HINT_KEY);
    const user = queryClient.getQueryData(sessionQuery.queryKey);
    if (signedInId === null) {
      endSession(queryClient);
    } else if (!user) {
      void queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey });
    } else if (user.id !== signedInId) {
      window.location.reload();
    }
  });
}

export function endSession(queryClient: QueryClient): void {
  setAccessToken(null);
  localStorage.removeItem(HINT_KEY);
  queryClient.setQueryData(sessionQuery.queryKey, null);
  // The next person on this device must not see what belonged to the last one
  queryClient.removeQueries({ queryKey: ["bookings"] });
  queryClient.removeQueries({ queryKey: ["tickets"] });
  queryClient.removeQueries({ queryKey: ["organizer"] });
  queryClient.removeQueries({ queryKey: ["waiting-room"] });
  queryClient.removeQueries({ queryKey: ["waitlist"] });
  queryClient.removeQueries({ queryKey: ["devices"] });
}

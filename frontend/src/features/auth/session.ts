import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { ApiError, setAccessToken } from "../../lib/api";
import { fetchCurrentUser } from "./auth.api";
import type { CurrentUser } from "./auth.types";

// Who is signed in. The answer is kept in the query cache, so every part of the app that asks
// gets the same one, and all of them update together.

/**
 * A note in the browser that someone signed in on this device before. Without it, every visit
 * would have to ask the server for a sign in that is not there.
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

export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: loadSession,
  // It only changes when we sign in or out ourselves
  staleTime: Infinity,
  // A first-time visitor is known to be signed out, without asking the server
  initialData: () => (hasSignedInBefore() ? undefined : null),
});

/** Call this after the server has accepted a sign in. Loads the user's details. */
export async function startSession(queryClient: QueryClient, accessToken: string): Promise<void> {
  setAccessToken(accessToken);
  localStorage.setItem(HINT_KEY, "yes");
  await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 });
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

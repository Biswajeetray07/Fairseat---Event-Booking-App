import { Navigate, Outlet, useLocation } from "react-router";
import { useSession } from "./auth.hooks";
import { AuthPageSkeleton } from "./AuthPage";

/** Wraps the pages that need a signed-in user. Visitors sign in first and then come back. */
export function RequireAuth() {
  const { user, isLoading } = useSession();
  const location = useLocation();

  if (isLoading) return <AuthPageSkeleton />;
  if (!user) {
    const from = location.pathname + location.search;
    return <Navigate to="/sign-in" replace state={{ from }} />;
  }
  return <Outlet />;
}

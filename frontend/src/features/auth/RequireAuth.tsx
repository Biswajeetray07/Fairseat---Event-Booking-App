import { Navigate, Outlet, useLocation } from "react-router";
import { useSession } from "./auth.hooks";
import { pathOf } from "./auth.navigation";
import { AuthPageSkeleton } from "./AuthPage";

/** Wraps the pages that need a signed-in user. Visitors sign in first and then come back. */
export function RequireAuth() {
  const { user, isLoading } = useSession();
  const location = useLocation();

  if (isLoading) return <AuthPageSkeleton />;
  if (!user) return <Navigate to="/sign-in" replace state={{ from: pathOf(location) }} />;
  return <Outlet />;
}

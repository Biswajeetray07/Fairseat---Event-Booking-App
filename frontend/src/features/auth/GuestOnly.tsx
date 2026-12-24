import { Navigate, Outlet, useLocation } from "react-router";
import { useSession } from "./auth.hooks";
import { returnPath } from "./auth.navigation";
import { AuthPageSkeleton } from "./AuthPage";

/**
 * Wraps the pages that only make sense when signed out. As soon as someone is signed in, it
 * sends them on to where they were going, so the pages never have to do that themselves.
 */
export function GuestOnly() {
  const { user, isLoading } = useSession();
  const location = useLocation();

  if (isLoading) return <AuthPageSkeleton />;
  if (user) return <Navigate to={returnPath(location.state)} replace />;
  return <Outlet />;
}

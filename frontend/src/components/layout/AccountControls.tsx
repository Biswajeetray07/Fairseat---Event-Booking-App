import { Link, useLocation } from "react-router";
import { useSession, useSignOut } from "../../features/auth/auth.hooks";
import { isAuthPath } from "../../features/auth/auth.navigation";
import { Button } from "../ui/Button";
import { ButtonLink } from "../ui/ButtonLink";
import { Skeleton } from "../ui/Skeleton";

interface AccountControlsProps {
  /** "bar" is the compact version in the header. "menu" fills the width of the phone menu. */
  layout: "bar" | "menu";
  /** Called when the visitor follows a link, so the phone menu can close. */
  onNavigate?: () => void;
}

/** "Sign in" for visitors. For a signed-in user: a link to their account, and "Sign out". */
export function AccountControls({ layout, onNavigate }: AccountControlsProps) {
  const { user, isLoading } = useSession();
  const signOut = useSignOut();
  const location = useLocation();
  const isMenu = layout === "menu";

  if (isLoading) return <Skeleton className={isMenu ? "h-10 w-full" : "h-9 w-20"} />;

  if (!user) {
    // After signing in, the visitor comes back to the page they are on now
    const state = isAuthPath(location.pathname)
      ? location.state
      : { from: location.pathname + location.search };

    return (
      <div className={isMenu ? "flex flex-col gap-2" : "flex"}>
        <ButtonLink to="/sign-in" state={state} size={isMenu ? "md" : "sm"} onClick={onNavigate}>
          Sign in
        </ButtonLink>
        {isMenu && (
          <ButtonLink to="/sign-up" state={state} variant="secondary" onClick={onNavigate}>
            Create account
          </ButtonLink>
        )}
      </div>
    );
  }

  const signOutLabel = signOut.isPending
    ? "Signing out"
    : signOut.isError
      ? "Try again"
      : "Sign out";

  return (
    <div className={isMenu ? "flex flex-col gap-3" : "flex items-center gap-2"}>
      {isMenu ? (
        <>
          <p className="caption-2 px-4 break-words text-ink-secondary">Signed in as {user.email}</p>
          <ButtonLink to="/account" variant="secondary" onClick={onNavigate}>
            Your account
          </ButtonLink>
        </>
      ) : (
        <Link
          to="/account"
          title={`Your account: ${user.email}`}
          className="title-5 flex size-8 items-center justify-center rounded-full bg-surface-muted text-ink uppercase transition-colors hover:bg-action hover:text-ink-inverted"
        >
          <span aria-hidden="true">{(user.name ?? user.email).charAt(0)}</span>
          <span className="sr-only normal-case">Your account, signed in as {user.email}</span>
        </Link>
      )}
      <Button
        variant="secondary"
        size={isMenu ? "md" : "sm"}
        disabled={signOut.isPending}
        onClick={() => signOut.mutate()}
      >
        {signOutLabel}
      </Button>
      {signOut.isError && (
        <p role="alert" className="sr-only">
          Signing out did not work. Try again.
        </p>
      )}
    </div>
  );
}

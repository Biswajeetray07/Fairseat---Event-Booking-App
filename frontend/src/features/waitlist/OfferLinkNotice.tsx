import { useLocation } from "react-router";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { pathOf } from "../auth/auth.navigation";

/** For someone who followed the link in our email, but there is no ticket to show them yet. */
export function OfferLinkNotice({ isSignedIn }: { isSignedIn: boolean }) {
  const location = useLocation();

  return (
    <aside
      aria-labelledby="offer-link-title"
      className="flex flex-col gap-6 rounded-2xl border border-line bg-surface p-4 md:p-6"
    >
      <div className="flex flex-col gap-2">
        <h2 id="offer-link-title" className="heading-6">
          {isSignedIn ? "There is no ticket for you right now" : "A ticket may be waiting for you"}
        </h2>
        <p className="body-6 text-ink-secondary">
          {isSignedIn
            ? "The time to buy it may be over, or our email went to another one of your accounts."
            : "Sign in with the account that got our email. The ticket is only kept for you for 10 minutes."}
        </p>
      </div>
      {!isSignedIn && (
        // The whole address, so this page still knows about the email afterwards
        <ButtonLink to="/sign-in" state={{ from: pathOf(location) }}>
          Sign in to see it
        </ButtonLink>
      )}
    </aside>
  );
}

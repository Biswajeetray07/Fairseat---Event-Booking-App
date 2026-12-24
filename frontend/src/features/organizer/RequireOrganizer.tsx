import { LockIcon } from "@phosphor-icons/react";
import { Outlet } from "react-router";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { Container } from "../../components/ui/Container";
import { StateMessage } from "../../components/ui/StateMessage";
import { useSession } from "../auth/auth.hooks";

/** Wraps the pages for organizers. Use it inside RequireAuth, which makes sure of a sign in. */
export function RequireOrganizer() {
  const { user } = useSession();
  if (user?.role === "ORGANIZER") return <Outlet />;

  return (
    <Container className="pt-16">
      <StateMessage
        icon={LockIcon}
        title="This area is for organizers"
        description="Your account is for buying tickets. To create events, sign up for an organizer account with another email address."
        action={<ButtonLink to="/events">Browse events</ButtonLink>}
      />
    </Container>
  );
}

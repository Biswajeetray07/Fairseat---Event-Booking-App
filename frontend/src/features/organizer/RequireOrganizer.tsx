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
    <Container className="pt-6">
      <StateMessage
        icon={LockIcon}
        figure="padlock"
        title="This area is for organizers"
        description="Your account is for buying tickets. You can become an organizer on your account page, and keep all your tickets."
        action={<ButtonLink to="/account#organizer">Go to your account</ButtonLink>}
      />
    </Container>
  );
}

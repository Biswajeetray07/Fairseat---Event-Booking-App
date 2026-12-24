import { CompassIcon } from "@phosphor-icons/react";
import { ButtonLink } from "../components/ui/ButtonLink";
import { Container } from "../components/ui/Container";
import { StateMessage } from "../components/ui/StateMessage";
import { usePageTitle } from "../hooks/usePageTitle";

export function NotFoundPage() {
  usePageTitle("Page not found");

  return (
    <Container className="pt-16">
      <StateMessage
        icon={CompassIcon}
        title="This page does not exist"
        description="The link may be old, or the address may have a typing mistake. The events are a good place to start again."
        action={<ButtonLink to="/events">Browse events</ButtonLink>}
      />
    </Container>
  );
}

import { WarningCircleIcon } from "@phosphor-icons/react";
import { Container } from "../components/ui/Container";
import { StateMessage } from "../components/ui/StateMessage";
import { buttonClasses } from "../components/ui/button-styles";

/** Shown in place of a page that crashed, so the visitor never sees a blank screen. */
export function ErrorPage() {
  return (
    <Container className="py-24">
      <StateMessage
        role="alert"
        icon={WarningCircleIcon}
        title="Something went wrong on this page"
        description="The problem is on our side, not yours. Loading the home page again usually fixes it."
        action={
          // A full page load on purpose, so the app starts again from a clean state
          <a href="/" className={buttonClasses()}>
            Go to the home page
          </a>
        }
      />
    </Container>
  );
}

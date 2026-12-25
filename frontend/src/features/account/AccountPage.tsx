import { Container } from "../../components/ui/Container";
import { usePageTitle } from "../../hooks/usePageTitle";
import { useSession } from "../auth/auth.hooks";
import { DevicesSection } from "./DevicesSection";
import { OrganizerSection } from "./OrganizerSection";
import { PasswordSection } from "./PasswordSection";
import { ProfileSection } from "./ProfileSection";

/** Use it inside RequireAuth, which makes sure of a sign in. */
export function AccountPage() {
  usePageTitle("Your account");
  const { user } = useSession();
  if (!user) return null;

  return (
    <Container className="pt-16">
      <div className="mx-auto flex max-w-2xl flex-col gap-10">
        <div className="flex flex-col gap-4">
          <h1 className="heading-4 md:heading-3">Your account</h1>
          <p className="body-3 text-ink-secondary">
            Your details, your password, and the devices you are signed in on.
          </p>
        </div>
        <div className="flex flex-col gap-6">
          <ProfileSection user={user} />
          <OrganizerSection user={user} />
          <PasswordSection user={user} />
          <DevicesSection />
        </div>
      </div>
    </Container>
  );
}

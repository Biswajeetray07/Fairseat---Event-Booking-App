import { TextLink } from "../../components/ui/TextLink";
import { LegalPage, LegalSection } from "./LegalPage";

export function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy"
      summary="FairSeat is a demo project. It stores only what it needs to show how booking works, and it shares nothing with anyone."
    >
      <LegalSection title="What we store">
        <p>
          When you create an account we store your email address, your name if you give one, and a
          scrambled form of your password that cannot be turned back into the password itself. If
          you are an organizer, everyone can see your name on the pages of your events.
        </p>
        <p>
          When you use the site we store the seats you hold, your bookings, your test payments and
          your tickets, and when a ticket was used to enter an event. For each device you sign in
          on, we also store its browser name and IP address. You can see them on{" "}
          <TextLink to="/account">your account page</TextLink>, and sign out a device you do not
          recognize.
        </p>
        <p>
          Organizers can scan tickets with their camera. The pictures are read in their browser, and
          we never receive them.
        </p>
      </LegalSection>

      <LegalSection title="Cookies">
        <p>
          FairSeat sets one cookie, and only after you sign in. It keeps you signed in for up to 7
          days. There are no advertising cookies and no trackers.
        </p>
        <p>
          Your browser also keeps a few small notes of its own, such as that you have signed in on
          this device, or the seats you picked just before you were asked to sign in, or an event
          you have not finished typing in. They are only used to make the site work.
        </p>
      </LegalSection>

      <LegalSection title="Email">
        <p>
          We email you the codes you ask for: one to confirm your address when you sign up, and one
          when you reset your password. If you join a waitlist, we email you when there is a ticket
          for you. We also tell you when a ticket you returned is sold, and when we have to refund a
          payment.
        </p>
      </LegalSection>

      <LegalSection title="Payments">
        <p>
          Payments run in test mode, and no real money moves. You pay on a page of the payment
          provider, which can be Stripe. FairSeat never sees or stores what you type there. Please
          never enter a real card.
        </p>
      </LegalSection>

      <LegalSection title="A word of caution">
        <p>
          Because this is a demo, please choose a password that you do not use anywhere else. The
          data of the demo can be deleted at any time without notice.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

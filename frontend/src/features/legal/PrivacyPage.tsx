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
          scrambled form of your password that cannot be turned back into the password itself.
        </p>
        <p>
          When you use the site we store the seats you hold, your bookings, your test payments and
          your tickets. For each device you sign in on, we also store its browser name and IP
          address, so that a stolen sign in can be noticed and ended.
        </p>
      </LegalSection>

      <LegalSection title="Cookies">
        <p>
          FairSeat sets one cookie, and only after you sign in. It keeps you signed in for up to 7
          days. There are no advertising cookies and no trackers.
        </p>
        <p>
          Your browser also keeps a few small notes of its own, such as that you have signed in on
          this device, or the seats you picked just before you were asked to sign in. They are only
          used to make the site work.
        </p>
      </LegalSection>

      <LegalSection title="Email">
        <p>
          We email you only the codes you ask for: one to confirm your address when you sign up, and
          one when you reset your password.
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

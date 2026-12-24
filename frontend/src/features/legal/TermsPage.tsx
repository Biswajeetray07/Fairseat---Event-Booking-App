import { LegalPage, LegalSection } from "./LegalPage";

export function TermsPage() {
  return (
    <LegalPage
      title="Terms"
      summary="FairSeat is a demo project built to show how a fair ticket sale can work. Please read this before you use it."
    >
      <LegalSection title="Nothing here is for sale">
        <p>
          The events on FairSeat are made up. A ticket from this site does not let you into any real
          venue, and a booking is not a contract for anything.
        </p>
      </LegalSection>

      <LegalSection title="No real payments">
        <p>
          Checkout runs in the test mode of a payment provider. Only test cards work, so please
          never enter a real one. It takes no money, and so its refunds return no money either.
        </p>
      </LegalSection>

      <LegalSection title="Fair use">
        <p>
          The limits on tickets and on holding seats apply to every account. Please do not try to
          get around them with extra accounts or automated requests, apart from load tests that you
          run on your own copy of the project.
        </p>
      </LegalSection>

      <LegalSection title="No guarantees">
        <p>
          The site is provided as it is. It can change, lose its data or go offline at any time
          without notice.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

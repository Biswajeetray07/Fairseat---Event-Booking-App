import { ArrowRightIcon } from "@phosphor-icons/react";
import { ButtonLink } from "../../../components/ui/ButtonLink";
import { Container } from "../../../components/ui/Container";
import { Figure } from "../../../components/ui/Figure";
import { Reveal } from "../../../components/ui/Reveal";

export function FinalCta() {
  return (
    <section className="py-16">
      <Container>
        <Reveal className="flex flex-col items-center gap-6 rounded-3xl bg-surface-inverted px-6 py-16 text-center shadow-lift md:py-24">
          <Figure name="turntable" tone="dark" />
          <div className="flex flex-col gap-4">
            <h2 className="heading-4 md:heading-3 text-ink-inverted">Find your seat</h2>
            <p className="body-3 max-w-md text-ink-inverted-secondary">
              Every payment ends in a ticket or a full refund.
            </p>
          </div>
          <ButtonLink to="/events" variant="inverted" size="lg">
            Browse events
            <ArrowRightIcon size={16} weight="bold" aria-hidden="true" />
          </ButtonLink>
        </Reveal>
      </Container>
    </section>
  );
}

import { ArrowRightIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { ButtonLink } from "../../../components/ui/ButtonLink";
import { Container } from "../../../components/ui/Container";
import { SeatMapPreview } from "./SeatMapPreview";

export function Hero() {
  return (
    <section className="pt-16 pb-24">
      <Container className="flex flex-col items-center gap-16">
        <div className="flex flex-col items-center gap-6 text-center">
          {/* The bottom padding stops the gradient from cutting off letters like "y" */}
          <h1 className="heading-3 sm:heading-2 lg:heading-1 max-w-[680px] bg-linear-to-r from-black to-[#666666] bg-clip-text pb-2 text-transparent">
            Fair tickets for the shows
            <br />
            everyone wants to see
          </h1>
          <p className="body-3 sm:title-2 max-w-[680px] text-ink-secondary">
            Pick your exact seat on a live map and it is held for 10 minutes while you pay. Every
            payment ends in a ticket or a full refund.
          </p>
          <ButtonLink to="/events">
            Browse events
            <ArrowRightIcon size={16} weight="bold" aria-hidden="true" />
          </ButtonLink>
          <p className="caption-2 flex max-w-md items-start gap-2 text-left text-ink-tertiary sm:items-center">
            <ShieldCheckIcon size={16} className="mt-0.5 shrink-0 sm:mt-0" aria-hidden="true" />
            In our load test, 100 buyers asked for the same seat at the same moment. Exactly 1 got
            it.
          </p>
        </div>
        <SeatMapPreview />
      </Container>
    </section>
  );
}

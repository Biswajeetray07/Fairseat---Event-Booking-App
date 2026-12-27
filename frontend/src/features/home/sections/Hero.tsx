import { ArrowRightIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { ButtonLink } from "../../../components/ui/ButtonLink";
import { Container } from "../../../components/ui/Container";
import { cn } from "../../../lib/cn";
import { SeatMapPreview } from "./SeatMapPreview";

const ARRIVE = "animate-rise-in motion-reduce:animate-fade-in";
/** Each part starts a little after the one before it. */
const delay = (step: number) => ({ animationDelay: `${step * 70}ms` });

export function Hero() {
  return (
    <section className="pt-10 pb-24">
      <Container className="flex flex-col items-center gap-16">
        {/* The parts arrive one after another, once, when the page opens */}
        <div className="flex flex-col items-center gap-6 text-center">
          {/* The bottom padding stops the gradient from cutting off letters like "y" */}
          <h1
            className={cn(
              ARRIVE,
              "heading-3 sm:heading-2 lg:heading-1 xl:display-1 max-w-5xl bg-linear-to-r from-ink to-accent bg-clip-text pb-2 text-transparent",
            )}
          >
            Fair tickets for the shows
            <br />
            everyone wants to see
          </h1>
          <p
            className={cn(ARRIVE, "body-3 sm:title-2 max-w-[680px] text-ink-secondary")}
            style={delay(1)}
          >
            Pick your exact seat on a live map and it is held for 10 minutes while you pay. Every
            payment ends in a ticket or a full refund.
          </p>
          <ButtonLink to="/events" size="lg" className={ARRIVE} style={delay(2)}>
            Browse events
            <ArrowRightIcon size={16} weight="bold" aria-hidden="true" />
          </ButtonLink>
          <p
            className={cn(
              ARRIVE,
              "caption-2 flex max-w-md items-start gap-2 text-left text-ink-tertiary sm:items-center",
            )}
            style={delay(3)}
          >
            <ShieldCheckIcon size={16} className="mt-0.5 shrink-0 sm:mt-0" aria-hidden="true" />
            In our load test, 100 buyers asked for the same seat at the same moment. Exactly 1 got
            it.
          </p>
        </div>
        <div className={cn(ARRIVE, "max-w-full")} style={delay(4)}>
          {/* Drifts a little as the page scrolls */}
          <SeatMapPreview />
        </div>
      </Container>
    </section>
  );
}

import { ButtonLink } from "../../../components/ui/ButtonLink";
import { Container } from "../../../components/ui/Container";
import { Reveal } from "../../../components/ui/Reveal";

// Both numbers come from our own load test. See "Results" in backend/README.md.

export function Proof() {
  return (
    <section className="py-16">
      <Container>
        <Reveal className="flex flex-col gap-10">
          <div className="flex max-w-2xl flex-col gap-4">
            <h2 className="heading-4 md:heading-3">We tested the moment everyone clicks at once</h2>
            <p className="body-3 text-ink-secondary">
              100 buyers asked for the same seat at the same moment. We ran that test twice: on an
              early version with no seat locking, and on FairSeat as it works today.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-12">
            <article className="flex flex-col gap-6 rounded-2xl border border-line bg-surface-subtle p-6 md:col-span-5 md:p-8">
              <h3 className="caption-1 text-ink-tertiary">Without seat locking</h3>
              <p className="display-1 text-ink-tertiary tabular-nums">100</p>
              <p className="body-3 text-ink-secondary">
                buyers were all sold the same seat. Every one of them saw it as free before the
                first booking was saved.
              </p>
            </article>
            <article className="flex flex-col gap-6 dark-glow rounded-2xl bg-surface-inverted p-6 shadow-lift md:col-span-7 md:p-8">
              <h3 className="caption-1 text-ink-inverted-secondary">On FairSeat</h3>
              <p className="display-1 text-ink-inverted tabular-nums">1</p>
              <p className="body-3 text-ink-inverted-secondary">
                buyer got the seat. The other 99 were told it was taken, and not a single request
                failed.
              </p>
            </article>
          </div>

          <div className="flex">
            <ButtonLink to="/demo" variant="secondary">
              Watch a sale sell out live
            </ButtonLink>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}

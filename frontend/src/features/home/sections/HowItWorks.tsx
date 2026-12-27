import { Container } from "../../../components/ui/Container";
import { FigureFrame } from "../../../components/ui/Figure";
import { Reveal } from "../../../components/ui/Reveal";

const STEPS = [
  {
    title: "Pick your seats",
    description:
      "Open an event and choose exact seats on the live map. Held and sold seats update on your screen as they change.",
  },
  {
    title: "Pay within 10 minutes",
    description:
      "Your seats are held while you check out. Let them go at any time and they return to the map at once.",
  },
  {
    title: "Get your tickets",
    description:
      "Each ticket has its own QR code, ready under My tickets as soon as the payment is confirmed.",
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-24 py-16">
      <Container>
        <Reveal className="grid gap-10 md:grid-cols-12">
          <div className="flex flex-col gap-4 md:col-span-5">
            <h2 className="heading-4 md:heading-3">How it works</h2>
            <p className="body-3 text-ink-secondary">
              Three steps, and you always know where you stand.
            </p>
            {/* A block of seats that rises where the pointer is, or as the page scrolls */}
            <div className="hidden md:block">
              <FigureFrame name="terrain" />
            </div>
          </div>
          <ol className="flex flex-col gap-2 md:col-span-7">
            {STEPS.map(({ title, description }, index) => (
              <li key={title} className="flex gap-6 rounded-2xl bg-surface-subtle p-6">
                <span className="heading-5 w-6 shrink-0 text-ink-tertiary tabular-nums">
                  {index + 1}
                </span>
                <div className="flex flex-col gap-2">
                  <h3 className="title-1">{title}</h3>
                  <p className="body-3 text-ink-secondary">{description}</p>
                </div>
              </li>
            ))}
          </ol>
        </Reveal>
      </Container>
    </section>
  );
}

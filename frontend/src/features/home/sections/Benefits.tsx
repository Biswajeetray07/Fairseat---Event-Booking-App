import {
  ArrowsCounterClockwiseIcon,
  ClockCountdownIcon,
  ShieldCheckIcon,
  UsersThreeIcon,
  type Icon,
} from "@phosphor-icons/react";
import { Container } from "../../../components/ui/Container";
import { FigureFrame, type FigureName } from "../../../components/ui/Figure";
import { Reveal } from "../../../components/ui/Reveal";
import { cn } from "../../../lib/cn";

interface Benefit {
  /** Shown until the drawing has loaded. */
  icon: Icon;
  /** A line drawing that stands for the promise. */
  figure: FigureName;
  title: string;
  description: string;
  /** How much of the row the card takes on large screens. Wide and narrow cards alternate. */
  width: string;
}

const BENEFITS: Benefit[] = [
  {
    icon: ShieldCheckIcon,
    figure: "padlock",
    title: "One seat, one buyer",
    description:
      "A seat is locked while a booking is saved, and the database itself refuses a second booking for it. Two people can never end up with the same seat.",
    width: "md:col-span-7",
  },
  {
    icon: ClockCountdownIcon,
    figure: "slow",
    title: "10 minutes to pay",
    description:
      "Once you hold your seats, nobody else can take them. A countdown shows how long you have to pay for them.",
    width: "md:col-span-5",
  },
  {
    icon: ArrowsCounterClockwiseIcon,
    figure: "vault",
    title: "A ticket or a full refund",
    description:
      "If your payment arrives after the hold ran out and someone else has the seats, the full amount goes back to you automatically.",
    width: "md:col-span-5",
  },
  {
    icon: UsersThreeIcon,
    figure: "lockers",
    title: "Limits that apply to everyone",
    description:
      "Each event caps the tickets one person can buy. Seats cannot be held again and again without paying, so nobody can block the best rows.",
    width: "md:col-span-7",
  },
];

export function Benefits() {
  return (
    <section className="py-16">
      <Container>
        <Reveal className="flex flex-col gap-10">
          <h2 className="heading-4 md:heading-3">What you can count on</h2>
          <ul className="grid gap-4 md:grid-cols-12">
            {BENEFITS.map(({ icon: BenefitIcon, figure, title, description, width }) => (
              <li
                key={title}
                className={cn(
                  "flex flex-col gap-6 rounded-2xl border border-line bg-surface p-6 md:p-8",
                  width,
                )}
              >
                <FigureFrame
                  name={figure}
                  fallback={
                    <span className="flex size-10 items-center justify-center rounded-xl border border-line bg-surface text-ink shadow-xs">
                      <BenefitIcon size={20} aria-hidden="true" />
                    </span>
                  }
                />
                <div className="flex flex-col gap-2">
                  <h3 className="title-1">{title}</h3>
                  <p className="body-3 text-ink-secondary">{description}</p>
                </div>
              </li>
            ))}
          </ul>
        </Reveal>
      </Container>
    </section>
  );
}

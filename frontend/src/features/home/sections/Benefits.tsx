import {
  ArrowsCounterClockwiseIcon,
  ClockCountdownIcon,
  ShieldCheckIcon,
  UsersThreeIcon,
  type Icon,
} from "@phosphor-icons/react";
import { Container } from "../../../components/ui/Container";
import { Reveal } from "../../../components/ui/Reveal";
import { cn } from "../../../lib/cn";

interface Benefit {
  icon: Icon;
  title: string;
  description: string;
  /** How much of the row the card takes on large screens. Wide and narrow cards alternate. */
  width: string;
}

const BENEFITS: Benefit[] = [
  {
    icon: ShieldCheckIcon,
    title: "One seat, one buyer",
    description:
      "A seat is locked while a booking is saved, and the database itself refuses a second booking for it. Two people can never end up with the same seat.",
    width: "md:col-span-7",
  },
  {
    icon: ClockCountdownIcon,
    title: "10 minutes to pay",
    description:
      "Your seats are held from the moment you pick them. A countdown shows how long you have, and nobody else can take them in that time.",
    width: "md:col-span-5",
  },
  {
    icon: ArrowsCounterClockwiseIcon,
    title: "A ticket or a full refund",
    description:
      "If your payment arrives after the hold ran out and someone else has the seats, the full amount goes back to you automatically.",
    width: "md:col-span-5",
  },
  {
    icon: UsersThreeIcon,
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
            {BENEFITS.map(({ icon: BenefitIcon, title, description, width }) => (
              <li
                key={title}
                className={cn(
                  "flex flex-col gap-6 rounded-2xl border border-line bg-surface p-6 md:p-8",
                  width,
                )}
              >
                <span className="flex size-10 items-center justify-center rounded-lg bg-surface-muted text-ink">
                  <BenefitIcon size={20} aria-hidden="true" />
                </span>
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

import { Container } from "../../../components/ui/Container";
import { TaglineReveal } from "../../../components/ui/TaglineReveal";

const LINES = [
  "The seat you pick is yours",
  "while you pay.",
  "Every payment ends in a ticket",
  "or a full refund.",
];

export function Tagline() {
  return (
    <section className="py-24">
      <Container>
        <TaglineReveal lines={LINES} className="heading-5 md:heading-3 mx-auto max-w-[680px]" />
      </Container>
    </section>
  );
}

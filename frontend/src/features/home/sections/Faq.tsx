import { CaretDownIcon } from "@phosphor-icons/react";
import { Container } from "../../../components/ui/Container";
import { Reveal } from "../../../components/ui/Reveal";

const QUESTIONS = [
  {
    question: "How long are my seats held?",
    answer:
      "For 10 minutes from the moment you press the button to hold them. Picking a seat on the map does not hold it yet. The checkout page shows a countdown. When it reaches zero, the seats go back on sale.",
  },
  {
    question: "What if my payment goes through after the hold ran out?",
    answer:
      "If nobody else has taken your seats, you still get your tickets. If someone has, the full amount is refunded automatically. You never pay without getting one or the other.",
  },
  {
    question: "Can two people end up with the same seat?",
    answer:
      "No. A seat is locked while a booking is saved, and the database refuses a second booking for it. In our load test, 100 buyers asked for one seat at the same moment and exactly 1 got it.",
  },
  {
    question: "How many tickets can I buy?",
    answer:
      "Each event has its own limit per person. It is 5 unless the organizer chose another number, and it counts the tickets you already bought for that event.",
  },
  {
    question: "Can I let go of seats I am holding?",
    answer:
      "Yes. Release them at checkout and they are free for others right away. To stop people from blocking seats, you can hold seats for one event 3 times in an hour without paying.",
  },
  {
    question: "Do I need an account?",
    answer:
      "You can browse events and seat maps without one. You sign in to hold seats, so that the limits apply to everyone in the same way.",
  },
  {
    question: "Where do I find my tickets?",
    answer:
      "Under My tickets, as soon as your payment is confirmed. Each ticket shows its seat and a QR code.",
  },
  {
    question: "Can I give a ticket to a friend?",
    answer:
      "Yes. Open the ticket and create a link for it. Your friend claims the ticket with their own account and gets a new QR code, and yours stops working. The link works once, for up to 48 hours.",
  },
  {
    question: "We are coming as a group. Does everyone need a phone?",
    answer:
      "No. Every seat has its own ticket and QR code, but if all of them are in your account, you can come in together. The person at the door scans one ticket and can let in the whole group.",
  },
  {
    question: "What if I cannot go? Can I resell my ticket?",
    answer:
      "Yes, for the price you paid. Offer your ticket to the waitlist of the event, up to 24 hours before it starts. If someone buys it, you get back what you paid for it. If nobody does, the ticket stays yours.",
  },
  {
    question: "The event is sold out. Can I still get a ticket?",
    answer:
      "Join the waitlist on the page of the event. Returned tickets are offered in the order in which people joined, always at the original price. You get an email and have 10 minutes to buy it.",
  },
  {
    question: "Is real money involved?",
    answer:
      "No. FairSeat is a demo project and the events are made up. Payments run in test mode, so only test cards work. Please never enter a real card.",
  },
];

export function Faq() {
  return (
    <section id="faq" className="scroll-mt-24 py-16">
      <Container>
        <Reveal className="grid gap-10 md:grid-cols-12">
          <h2 className="heading-4 md:heading-3 md:col-span-5">Questions and answers</h2>
          <div className="flex flex-col gap-2 md:col-span-7">
            {QUESTIONS.map(({ question, answer }) => (
              <details key={question} className="group rounded-2xl border border-line bg-surface">
                <summary className="title-3 flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl p-4 transition-colors hover:bg-surface-subtle [&::-webkit-details-marker]:hidden">
                  {question}
                  <CaretDownIcon
                    size={16}
                    aria-hidden="true"
                    className="shrink-0 text-ink-tertiary transition-transform duration-500 group-open:rotate-180"
                  />
                </summary>
                <p className="body-3 px-4 pb-4 text-ink-secondary">{answer}</p>
              </details>
            ))}
          </div>
        </Reveal>
      </Container>
    </section>
  );
}

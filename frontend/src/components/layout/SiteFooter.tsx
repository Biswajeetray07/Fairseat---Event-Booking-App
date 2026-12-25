import { Link } from "react-router";
import { Container } from "../ui/Container";
import { Logo } from "./Logo";

const FOOTER_LINKS = [
  { to: "/events", label: "Events" },
  { to: "/demo", label: "Live demo" },
  { to: "/privacy", label: "Privacy" },
  { to: "/terms", label: "Terms" },
];

export function SiteFooter() {
  return (
    <footer className="mt-24 bg-surface-subtle py-12">
      <Container className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
        <div className="flex max-w-md flex-col items-start gap-3">
          <Logo className="-ml-2" />
          <p className="caption-2 text-ink-secondary">
            FairSeat is a demo project. The events are made up and payments run in test mode, so no
            real money moves.
          </p>
        </div>
        <nav aria-label="Footer" className="flex gap-6">
          {FOOTER_LINKS.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="caption-1 rounded-sm text-ink-secondary transition-colors hover:text-ink"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </Container>
    </footer>
  );
}

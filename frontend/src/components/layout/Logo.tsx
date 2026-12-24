import { TicketIcon } from "@phosphor-icons/react";
import { Link } from "react-router";
import { cn } from "../../lib/cn";

interface LogoProps {
  className?: string;
  onClick?: () => void;
}

/** The FairSeat name and mark. It always leads to the home page. */
export function Logo({ className, onClick }: LogoProps) {
  return (
    <Link
      to="/"
      aria-label="FairSeat home"
      onClick={onClick}
      className={cn("title-3 flex items-center gap-2 rounded-lg px-2 py-1 text-ink", className)}
    >
      <span className="flex size-6 items-center justify-center rounded-md bg-action text-ink-inverted">
        <TicketIcon size={16} weight="fill" aria-hidden="true" />
      </span>
      FairSeat
    </Link>
  );
}

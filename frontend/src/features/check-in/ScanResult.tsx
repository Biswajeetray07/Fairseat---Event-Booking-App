import { CheckCircleIcon, WarningIcon, XCircleIcon, type Icon } from "@phosphor-icons/react";
import { Button } from "../../components/ui/Button";
import { ApiError } from "../../lib/api";
import { errorMessage } from "../../lib/api-errors";
import { cn } from "../../lib/cn";
import { formatDateTime } from "../../lib/format";
import type { CheckedInTicket } from "./check-in.types";

/** The answers that mean "do not let this person in". After any other error, nobody knows. */
const REFUSALS: Record<string, string | undefined> = {
  TICKET_USED: "Already used",
  TICKET_OUTDATED: "This code is too old",
  TICKET_RETURNED: "This ticket was returned",
  TICKET_FOR_OTHER_EVENT: "Wrong event",
  TICKET_INVALID: "Not a valid ticket",
  CHECK_IN_NOT_OPEN: "Too early",
};

type Outcome = "accepted" | "refused" | "unknown";

const OUTCOMES: Record<Outcome, { icon: Icon; className: string }> = {
  accepted: { icon: CheckCircleIcon, className: "border-success bg-success-subtle text-success" },
  refused: { icon: XCircleIcon, className: "border-danger bg-danger-subtle text-danger" },
  unknown: { icon: WarningIcon, className: "border-warning bg-warning-subtle text-warning" },
};

interface Result {
  outcome: Outcome;
  title: string;
  text: string;
}

function describeSeat({ section, rowLabel, number, tier }: CheckedInTicket): string {
  return `${section}, row ${rowLabel}, seat ${number}. ${tier}.`;
}

function describeError(error: Error): Result {
  const title = error instanceof ApiError && error.code ? REFUSALS[error.code] : undefined;
  if (!title) {
    return { outcome: "unknown", title: "We could not check this ticket", text: error.message };
  }
  if (error instanceof ApiError && error.code === "TICKET_USED") {
    const ticket = error.details as CheckedInTicket;
    return {
      outcome: "refused",
      title,
      text: `Someone came in with it on ${formatDateTime(ticket.checkedInAt)}. ${describeSeat(ticket)}`,
    };
  }
  return { outcome: "refused", title, text: `${errorMessage(error)}.` };
}

interface ScanResultProps {
  /** Null while the server is still checking. */
  answer: { ticket: CheckedInTicket } | { error: Error } | null;
  onNext: () => void;
  onRetry: () => void;
}

/** Tells the person at the door what to do, in large letters. */
export function ScanResult({ answer, onNext, onRetry }: ScanResultProps) {
  if (!answer) {
    return (
      <div
        role="status"
        className="heading-6 relative flex flex-col items-center justify-center rounded-3xl border border-line bg-surface p-6 text-center"
      >
        Checking the ticket
      </div>
    );
  }

  const { outcome, title, text }: Result =
    "ticket" in answer
      ? { outcome: "accepted", title: "Let them in", text: describeSeat(answer.ticket) }
      : describeError(answer.error);
  const { icon: OutcomeIcon, className } = OUTCOMES[outcome];

  return (
    <div
      className={cn(
        "relative flex flex-col items-center justify-center gap-6 rounded-3xl border p-6 text-center",
        className,
      )}
    >
      <OutcomeIcon size={72} weight="fill" aria-hidden="true" />
      <div role="alert" className="flex flex-col gap-2">
        <h2 className="heading-4">{title}</h2>
        <p className="body-3 text-ink">{text}</p>
      </div>
      {/* Waits for a tap, so a green screen from the last guest never lets the next one in */}
      <div className="flex flex-wrap justify-center gap-2">
        {outcome === "unknown" && <Button onClick={onRetry}>Check it again</Button>}
        <Button
          autoFocus
          variant={outcome === "unknown" ? "secondary" : "primary"}
          onClick={onNext}
        >
          Next ticket
        </Button>
      </div>
    </div>
  );
}

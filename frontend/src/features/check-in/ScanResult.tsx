import { CheckCircleIcon, WarningIcon, XCircleIcon, type Icon } from "@phosphor-icons/react";
import { Button } from "../../components/ui/Button";
import { ApiError } from "../../lib/api";
import { errorMessage } from "../../lib/api-errors";
import { cn } from "../../lib/cn";
import { formatDateTime } from "../../lib/format";
import type { CheckedInTicket, CheckInResult } from "./check-in.types";
import { describeSeat, describeSeats } from "./describe-seat";

/** What happened to the last scan, or to the group that came with it. */
export type ScanAnswer =
  | { type: "checking"; text: string }
  | { type: "one"; ticket: CheckInResult }
  | { type: "group"; tickets: CheckedInTicket[] }
  | { type: "failed"; error: Error }
  /** The first person is in, but the others are not. */
  | { type: "group-failed"; error: Error };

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

function describe(answer: Exclude<ScanAnswer, { type: "checking" }>): Result {
  switch (answer.type) {
    case "one": {
      const { others } = answer.ticket;
      const seat = describeSeat(answer.ticket);
      return {
        outcome: "accepted",
        title: "Let them in",
        text:
          others.length > 0
            ? `${seat} The same person also has tickets for ${describeSeats(others)}`
            : seat,
      };
    }
    case "group":
      return {
        outcome: "accepted",
        // Another door may have let in the others in the meantime
        title:
          answer.tickets.length === 1 ? "Let them in" : `Let in ${answer.tickets.length} people`,
        text: describeSeats(answer.tickets),
      };
    case "failed":
      return describeError(answer.error);
    case "group-failed":
      return {
        outcome: "unknown",
        title: "We could not check in the others",
        text: `The first person can go in. ${answer.error.message}`,
      };
  }
}

interface ScanResultProps {
  answer: ScanAnswer;
  onNext: () => void;
  onRetry: () => void;
  /** Lets in everyone else whose ticket is on the same phone. */
  onLetInOthers: () => void;
}

/** Tells the person at the door what to do, in large letters. */
export function ScanResult({ answer, onNext, onRetry, onLetInOthers }: ScanResultProps) {
  if (answer.type === "checking") {
    return (
      <div
        role="status"
        className="heading-6 relative flex flex-col items-center justify-center rounded-3xl border border-line bg-surface p-6 text-center"
      >
        {answer.text}
      </div>
    );
  }

  const { outcome, title, text } = describe(answer);
  const { icon: OutcomeIcon, className } = OUTCOMES[outcome];
  const otherCount = answer.type === "one" ? answer.ticket.others.length : 0;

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
      {/* A valid ticket goes away by itself after a moment, see CheckInPage */}
      <div className="flex flex-wrap justify-center gap-2">
        {outcome === "unknown" && <Button onClick={onRetry}>Check it again</Button>}
        {otherCount > 0 && <Button onClick={onLetInOthers}>Let in all {otherCount + 1}</Button>}
        {/* It has the focus, so pressing Enter once too often lets nobody else in */}
        <Button
          autoFocus
          variant={outcome === "unknown" || otherCount > 0 ? "secondary" : "primary"}
          onClick={onNext}
        >
          {otherCount > 0 ? "Only this one" : "Next ticket"}
        </Button>
      </div>
    </div>
  );
}

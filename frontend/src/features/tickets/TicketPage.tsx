import {
  ArrowLeftIcon,
  CalendarBlankIcon,
  MapPinIcon,
  TicketIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { QRCodeSVG } from "qrcode.react";
import { useParams } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { Container } from "../../components/ui/Container";
import { Skeleton } from "../../components/ui/Skeleton";
import { StateMessage } from "../../components/ui/StateMessage";
import { TextLink } from "../../components/ui/TextLink";
import { usePageTitle } from "../../hooks/usePageTitle";
import { ApiError } from "../../lib/api";
import { errorMessage } from "../../lib/api-errors";
import { formatDateTime, formatMoney } from "../../lib/format";
import { DownloadTicket } from "./DownloadTicket";
import { ReturnTicket } from "./ReturnTicket";
import { ShareTicket } from "./ShareTicket";
import { useTicket } from "./tickets.hooks";
import type { Ticket } from "./tickets.types";

/** In pixels. Large enough to scan from a phone held at arm's length. */
const QR_SIZE = 224;

/** In groups of 4, which are easier to read out. */
function groupCode(code: string): string {
  return code.replace(/.{4}(?=.)/g, "$& ");
}

function TicketCard({ ticket }: { ticket: Ticket }) {
  const { event } = ticket;
  const facts = [
    { label: "Section", value: ticket.section },
    { label: "Row", value: ticket.rowLabel },
    { label: "Seat", value: String(ticket.number) },
    { label: ticket.tier, value: formatMoney(ticket.price, ticket.currency) },
  ];

  return (
    <article className="ticket">
      {/* The dark part says what the ticket is for. The light part below is what gets scanned. */}
      <div className="ticket-top dark-glow flex flex-col gap-6 rounded-t-3xl bg-surface-inverted p-6 text-ink-inverted">
        <div className="flex flex-col gap-2">
          <h1 className="heading-4">{event.title}</h1>
          <ul className="body-6 flex flex-col gap-1 text-ink-inverted-secondary">
            <li className="flex items-center gap-2">
              <CalendarBlankIcon size={16} className="shrink-0" aria-hidden="true" />
              {formatDateTime(event.startsAt, event.timeZone)}
            </li>
            <li className="flex items-center gap-2">
              <MapPinIcon size={16} className="shrink-0" aria-hidden="true" />
              {event.venue}, {event.city}
            </li>
          </ul>
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
          {facts.map(({ label, value }) => (
            <div key={label} className="flex flex-col gap-1">
              <dt className="caption-5 text-ink-inverted-secondary">{label}</dt>
              <dd className="heading-6 tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="ticket-bottom flex flex-col items-center gap-4 rounded-b-3xl bg-surface px-6 pt-8 pb-6">
        {/* Always black on white, because scanners need the contrast */}
        <div className="rounded-2xl border border-line bg-white p-4">
          <QRCodeSVG
            value={ticket.qrCode}
            size={QR_SIZE}
            level="M"
            bgColor="#ffffff"
            fgColor="#0a0a0a"
            title="The QR code of this ticket"
          />
        </div>
        {ticket.checkedInAt ? (
          <>
            <Badge>Used</Badge>
            <p className="caption-2 max-w-xs text-center text-ink-secondary">
              Someone came in with this ticket on {formatDateTime(ticket.checkedInAt)}. It cannot be
              used again.
            </p>
          </>
        ) : (
          <>
            <p className="caption-2 max-w-xs text-center text-ink-secondary">
              Show this code at the entrance. It belongs to this seat only, and it is signed so that
              nobody can make one up.
            </p>
            <p className="caption-2 max-w-xs text-center text-ink-secondary">
              If it cannot be scanned, read this out:{" "}
              <span className="body-4 block text-ink tabular-nums">
                {groupCode(ticket.manualCode)}
              </span>
            </p>
            <DownloadTicket ticket={ticket} />
          </>
        )}
      </div>
    </article>
  );
}

export function TicketPage() {
  const { id = "" } = useParams();
  const ticket = useTicket(id);
  const isGone = ticket.error instanceof ApiError && ticket.error.status === 404;
  usePageTitle("Your ticket");

  return (
    <Container className="pt-6">
      <div className="mx-auto flex max-w-xl flex-col gap-6">
        <TextLink to="/tickets" className="body-5 flex items-center gap-1 self-start">
          <ArrowLeftIcon size={16} aria-hidden="true" />
          All tickets
        </TextLink>

        {ticket.isPending ? (
          <div role="status" aria-label="Loading your ticket">
            <Skeleton className="h-144 rounded-3xl" />
          </div>
        ) : ticket.data && !isGone ? (
          // Stays on the page without a connection, because people need it at the entrance
          <>
            <TicketCard ticket={ticket.data} />
            {!ticket.data.checkedInAt && (
              <>
                {!ticket.data.isListed && <ShareTicket ticket={ticket.data} />}
                <ReturnTicket ticket={ticket.data} />
              </>
            )}
          </>
        ) : isGone ? (
          <StateMessage
            icon={TicketIcon}
            title="This ticket is not in your account"
            description="If you shared it, your friend has claimed it. If you returned it, someone has bought it, and your booking shows the refund. Otherwise the link may be wrong, or the ticket may belong to another account."
            action={<ButtonLink to="/tickets">See your tickets</ButtonLink>}
          />
        ) : (
          <StateMessage
            role="alert"
            icon={WarningCircleIcon}
            title="Your ticket could not be loaded"
            description={errorMessage(ticket.error)}
            action={
              <Button variant="secondary" onClick={() => void ticket.refetch()}>
                Try again
              </Button>
            }
          />
        )}
      </div>
    </Container>
  );
}

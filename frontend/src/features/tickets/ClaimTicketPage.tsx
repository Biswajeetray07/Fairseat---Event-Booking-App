import {
  CalendarBlankIcon,
  LinkBreakIcon,
  MapPinIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { useLocation, useNavigate } from "react-router";
import { Button } from "../../components/ui/Button";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { Container } from "../../components/ui/Container";
import { FormMessage } from "../../components/ui/FormMessage";
import { Skeleton } from "../../components/ui/Skeleton";
import { StateMessage } from "../../components/ui/StateMessage";
import { usePageTitle } from "../../hooks/usePageTitle";
import { ApiError } from "../../lib/api";
import { errorMessage } from "../../lib/api-errors";
import { formatDateTime } from "../../lib/format";
import { useSession } from "../auth/auth.hooks";
import { useClaimTicket, useSharedTicket } from "./tickets.hooks";
import type { SharedTicket } from "./tickets.types";

function SharedTicketCard({ ticket }: { ticket: SharedTicket }) {
  const { event } = ticket;
  const facts = [
    { label: "Section", value: ticket.section },
    { label: "Row", value: ticket.rowLabel },
    { label: "Seat", value: String(ticket.number) },
    { label: "Price tier", value: ticket.tier },
  ];

  return (
    <article className="flex flex-col gap-6 rounded-3xl border border-line bg-surface p-6 shadow-lift">
      <div className="flex flex-col gap-2">
        <h2 className="heading-5">{event.title}</h2>
        <ul className="body-6 flex flex-col gap-1 text-ink-secondary">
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
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {facts.map(({ label, value }) => (
          <div key={label} className="flex flex-col gap-1 rounded-xl bg-surface-subtle p-3">
            <dt className="caption-5 text-ink-tertiary">{label}</dt>
            <dd className="body-1 tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function ClaimButtons({ token }: { token: string }) {
  const { user, isLoading } = useSession();
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  const claim = useClaimTicket();

  if (isLoading) return <Skeleton className="h-10 w-full" />;

  if (!user) {
    // Brings them back here with the same link
    const state = { from: pathname + hash };
    return (
      <div className="flex flex-col gap-2">
        <ButtonLink to="/sign-in" state={state}>
          Sign in to claim it
        </ButtonLink>
        <ButtonLink to="/sign-up" state={state} variant="secondary">
          Create an account
        </ButtonLink>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {claim.isError && <FormMessage tone="error">{errorMessage(claim.error)}</FormMessage>}
      <Button
        disabled={claim.isPending}
        onClick={() =>
          claim.mutate(token, {
            onSuccess: ({ ticketId }) => void navigate(`/tickets/${ticketId}`, { replace: true }),
          })
        }
      >
        {claim.isPending ? "Claiming your ticket" : "Claim this ticket"}
      </Button>
      <p className="caption-2 text-center text-ink-tertiary">It will be saved to {user.email}.</p>
    </div>
  );
}

function SharedTicketLoader({ token }: { token: string }) {
  const ticket = useSharedTicket(token);

  if (ticket.isPending) {
    return (
      <div role="status" aria-label="Loading the ticket">
        <Skeleton className="h-80 rounded-3xl" />
      </div>
    );
  }

  if (ticket.isError) {
    const { error } = ticket;
    const isRefused = error instanceof ApiError && (error.status === 404 || error.status === 409);
    return isRefused ? (
      <StateMessage
        icon={LinkBreakIcon}
        title="This link does not work"
        description={error.message}
        action={<ButtonLink to="/tickets">See your tickets</ButtonLink>}
      />
    ) : (
      <StateMessage
        role="alert"
        icon={WarningCircleIcon}
        title="The ticket could not be loaded"
        description={error.message}
        action={
          <Button variant="secondary" onClick={() => void ticket.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  return (
    <>
      <div className="flex flex-col gap-4">
        <h1 className="heading-4 md:heading-3">A ticket for you</h1>
        <p className="body-3 text-ink-secondary">
          Someone wants to give you this ticket. Claim it by {formatDateTime(ticket.data.expiresAt)}
          , before anyone else with the link does.
        </p>
      </div>
      <SharedTicketCard ticket={ticket.data} />
      <ClaimButtons token={token} />
    </>
  );
}

/** Where a link to a shared ticket leads. The secret comes after the # in the address. */
export function ClaimTicketPage() {
  const { hash } = useLocation();
  const token = hash.slice(1);
  usePageTitle("Claim a ticket");

  return (
    <Container className="pt-6">
      <div className="mx-auto flex max-w-xl flex-col gap-8">
        {token ? (
          <SharedTicketLoader key={token} token={token} />
        ) : (
          <StateMessage
            icon={LinkBreakIcon}
            title="This link is not complete"
            description="Open the whole link that your friend sent you, or ask for a new one."
            action={<ButtonLink to="/events">Browse events</ButtonLink>}
          />
        )}
      </div>
    </Container>
  );
}

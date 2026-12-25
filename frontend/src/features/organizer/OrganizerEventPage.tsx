import { CalendarBlankIcon, MapPinIcon, TicketIcon } from "@phosphor-icons/react";
import { useNavigate, useParams } from "react-router";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { ConfirmButton } from "../../components/ui/ConfirmButton";
import { FormMessage } from "../../components/ui/FormMessage";
import { usePageTitle } from "../../hooks/usePageTitle";
import { errorMessage } from "../../lib/api-errors";
import { formatDateTime, formatMoney, formatNumber } from "../../lib/format";
import { EventSales } from "./EventSales";
import { EventStatusBadge } from "./EventStatusBadge";
import { useDeleteDraft, usePublishEvent } from "./organizer.hooks";
import type { OwnEventDetail } from "./organizer.types";
import { OrganizerPageFrame } from "./OrganizerPageFrame";
import { OwnEventLoader } from "./OwnEventLoader";
import { PosterEditor } from "./PosterEditor";
import { SalesPause } from "./SalesPause";
import { WaitingRoomSwitch } from "./WaitingRoomSwitch";

/** A draft's own actions: change it, delete it, or make it public after a second look. */
function DraftActions({ event }: { event: OwnEventDetail }) {
  const navigate = useNavigate();
  const publish = usePublishEvent(event.id);
  const remove = useDeleteDraft(event.id);
  const error = publish.error ?? remove.error;

  return (
    <section
      aria-label="Publish this draft"
      className="flex flex-col gap-4 rounded-2xl border border-line bg-surface-subtle p-4 md:p-6"
    >
      <div className="flex flex-col gap-2">
        <h2 className="heading-6">This is a draft</h2>
        <p className="body-3 text-ink-secondary">
          Only you can see it. Once it is published, everyone can, and its details, seats and prices
          can no longer be changed.
        </p>
      </div>

      {error && <FormMessage tone="error">{errorMessage(error)}</FormMessage>}

      <div className="flex flex-wrap gap-2">
        <ConfirmButton
          label="Publish this event"
          variant="primary"
          question="Publish it now? This cannot be undone."
          confirmLabel="Yes, publish it"
          cancelLabel="Not yet"
          busyLabel="Publishing your event"
          isBusy={publish.isPending}
          disabled={remove.isPending}
          onConfirm={() => {
            remove.reset();
            publish.mutate();
          }}
        />
        <ButtonLink to={`/organizer/events/${event.id}/edit`} variant="secondary">
          Change the draft
        </ButtonLink>
        <ConfirmButton
          label="Delete the draft"
          question="Delete this draft with all its seats and prices? You cannot get it back."
          confirmLabel="Yes, delete it"
          cancelLabel="Keep it"
          busyLabel="Deleting your draft"
          isBusy={remove.isPending}
          disabled={publish.isPending}
          onConfirm={() => {
            publish.reset();
            remove.mutate(undefined, {
              onSuccess: () => void navigate("/organizer", { replace: true }),
            });
          }}
        />
      </div>
    </section>
  );
}

function OwnEventView({ event }: { event: OwnEventDetail }) {
  usePageTitle(event.title);
  const isPublished = event.status === "PUBLISHED";

  return (
    <>
      <header className="flex flex-col gap-4">
        <div className="flex">
          <EventStatusBadge status={event.status} />
        </div>
        <h1 className="heading-4 md:heading-3">{event.title}</h1>
        <ul className="body-3 flex flex-col gap-x-6 gap-y-2 text-ink-secondary md:flex-row md:flex-wrap">
          <li className="flex items-center gap-2">
            <CalendarBlankIcon size={20} className="shrink-0" aria-hidden="true" />
            {formatDateTime(event.startsAt, event.timeZone)}
          </li>
          <li className="flex items-center gap-2">
            <MapPinIcon size={20} className="shrink-0" aria-hidden="true" />
            {event.venue}, {event.city}
          </li>
          <li className="flex items-center gap-2">
            <TicketIcon size={20} className="shrink-0" aria-hidden="true" />
            Up to {event.ticketLimit} tickets per person
          </li>
        </ul>
        {event.description && <p className="body-3 text-ink-secondary">{event.description}</p>}
        <p className="body-6 text-ink-secondary">
          Ticket sales open on {formatDateTime(event.salesOpenAt, event.timeZone)}.
        </p>
      </header>

      {isPublished ? (
        <>
          <div className="flex flex-wrap gap-2">
            <ButtonLink to={`/organizer/events/${event.id}/check-in`}>Check people in</ButtonLink>
            <ButtonLink to={`/events/${event.id}`} variant="secondary">
              See the page that buyers see
            </ButtonLink>
          </div>
          <EventSales eventId={event.id} />
          <SalesPause event={event} />
          <WaitingRoomSwitch event={event} />
          {event.canUploadPoster && <PosterEditor event={event} />}
        </>
      ) : (
        <>
          <DraftActions event={event} />
          <section aria-labelledby="layout-title" className="flex flex-col gap-4">
            <h2 id="layout-title" className="heading-6">
              Seats and prices
            </h2>
            <p className="body-3 text-ink-secondary tabular-nums">
              {formatNumber(event.seatCount)} seats in total.
            </p>
            <ul className="flex flex-wrap gap-2">
              {event.priceTiers.map((tier) => (
                <li
                  key={tier.id}
                  className="flex items-baseline gap-2 rounded-xl border border-line px-3 py-2"
                >
                  <span className="body-5">{tier.name}</span>
                  <span className="body-4 tabular-nums">
                    {formatMoney(tier.price, tier.currency)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <WaitingRoomSwitch event={event} />
          {event.canUploadPoster && <PosterEditor event={event} />}
        </>
      )}
    </>
  );
}

export function OrganizerEventPage() {
  const { id = "" } = useParams();

  return (
    <OrganizerPageFrame backTo="/organizer" backLabel="My events">
      <OwnEventLoader id={id}>
        {(event) => <OwnEventView key={event.id} event={event} />}
      </OwnEventLoader>
    </OrganizerPageFrame>
  );
}

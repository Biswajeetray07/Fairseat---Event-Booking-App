import { CalendarXIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { Container } from "../../components/ui/Container";
import { Skeleton } from "../../components/ui/Skeleton";
import { StateMessage } from "../../components/ui/StateMessage";
import { useNow } from "../../hooks/useNow";
import { usePageTitle } from "../../hooks/usePageTitle";
import { ApiError } from "../../lib/api";
import { cn } from "../../lib/cn";
import { formatCount, formatCountdown, formatList, formatMoney } from "../../lib/format";
import { useSession } from "../auth/auth.hooks";
import { isActiveHold } from "../bookings/booking-status";
import { useBookings, useHoldSeats } from "../bookings/bookings.hooks";
import { describeHoldProblem } from "../bookings/hold-problems";
import { HOLD_PANEL_ID, HoldPanel, type HoldButton, type PickedSeat } from "../bookings/HoldPanel";
import { MobileHoldBar } from "../bookings/MobileHoldBar";
import { clearSavedSelection, saveSelection } from "../seats/saved-selection";
import { seatName, seatsLeftAt } from "../seats/seat-layout";
import { SeatMap } from "../seats/SeatMap";
import { SeatMapSkeleton } from "../seats/SeatMapSkeleton";
import { useSeatPicker } from "../seats/useSeatPicker";
import { statusAt } from "../waiting-room/turn";
import { useWaitingRoom } from "../waiting-room/waiting-room.hooks";
import { WaitingRoomNotice } from "../waiting-room/WaitingRoomNotice";
import { TicketOffer } from "../waitlist/TicketOffer";
import { OfferLinkNotice } from "../waitlist/OfferLinkNotice";
import { useWaitlistPlace } from "../waitlist/waitlist.hooks";
import { WaitlistPanel } from "../waitlist/WaitlistPanel";
import { EventDetails, type SaleState } from "./EventDetails";
import type { EventDetail } from "./events.types";
import { useEvent } from "./useEvent";

function saleStateAt(event: EventDetail, serverNow: number): SaleState {
  if (serverNow < Date.parse(event.salesOpenAt)) return "not-open";
  if (serverNow >= Date.parse(event.startsAt)) return "closed";
  return event.salesPaused ? "paused" : "open";
}

/** The details of one event, its live seat map, and the seats the visitor has picked. */
function EventContent({ event }: { event: EventDetail }) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { user, isLoading: isSessionLoading } = useSession();
  const picker = useSeatPicker(event.id, event.ticketLimit);
  const hold = useHoldSeats(event.id);
  const serverNow = useNow();

  const tiers = useMemo(
    () => new Map(event.priceTiers.map((tier) => [tier.id, tier])),
    [event.priceTiers],
  );
  const tierLabels = useMemo(
    () =>
      new Map(
        event.priceTiers.map((tier) => [
          tier.id,
          `${tier.name} · ${formatMoney(tier.price, tier.currency)}`,
        ]),
      ),
    [event.priceTiers],
  );

  const { toggle, seatsById } = picker;
  const { reset: clearHoldProblem } = hold;
  const toggleSeat = useCallback(
    (id: number) => {
      clearHoldProblem();
      toggle(id);
    },
    [clearHoldProblem, toggle],
  );

  // ─── What the visitor has picked ───
  const { currency } = event;
  const pickedIds = [...picker.selectedIds].sort((a, b) => a - b);
  let total = 0;
  const pickedSeats: PickedSeat[] = [];
  for (const id of pickedIds) {
    const seat = seatsById?.get(id);
    const price = seat && tiers.get(seat.tierId)?.price;
    if (!seat || price === undefined) continue;

    total += price;
    pickedSeats.push({
      id,
      name: seatName(seat),
      section: seat.section,
      priceLabel: formatMoney(price, currency),
    });
  }
  const totalLabel = formatMoney(total, currency);

  // ─── What the visitor already has ───
  const ownBookings = useBookings({ eventId: event.id, enabled: user !== null }).data ?? [];
  const activeHold = user
    ? ownBookings.find((booking) => isActiveHold(booking, serverNow))
    : undefined;
  const ownSeatIds = new Set(
    ownBookings
      .filter((booking) => booking === activeHold || booking.status === "CONFIRMED")
      .flatMap((booking) => booking.seats.filter((seat) => !seat.refund))
      .map((seat) => seat.id),
  );

  // ─── Seats that are gone ───
  // Our own seats change to "held" a moment before the next page opens, which is not a loss
  const isHolding = hold.isPending || hold.isSuccess;
  const lostNames = (isHolding || activeHold ? [] : picker.lostIds).flatMap((id) => {
    const seat = seatsById?.get(id);
    return seat && !ownSeatIds.has(id) ? [seatName(seat)] : [];
  });
  const hasLostSeats = lostNames.length > 0;
  // Those get the notice below, which also says what is left
  const holdProblem = hold.isError ? describeHoldProblem(hold.error) : undefined;
  const problem = holdProblem?.takenSeatIds.length ? undefined : holdProblem;

  let notice: string | undefined;
  if (hasLostSeats) {
    const lost =
      lostNames.length === 1
        ? `Seat ${lostNames[0]} was just taken by someone else.`
        : `Seats ${formatList(lostNames)} were just taken by someone else.`;
    const left = formatList(pickedSeats.map((seat) => seat.name));
    notice = left ? `${lost} You still have ${left}.` : lost;
  } else if (picker.hitLimit) {
    notice = `One person can pick at most ${event.ticketLimit} seats for this event.`;
  }

  // ─── Holding them ───
  const sale = saleStateAt(event, serverNow);
  const hasLine = event.waitingRoom !== null && sale !== "closed";
  const room = useWaitingRoom(event.id, { enabled: hasLine && user !== null }).data;
  const turnEndsAt =
    room && statusAt(room, serverNow) === "INSIDE" && room.expiresAt
      ? Date.parse(room.expiresAt)
      : null;
  const hasToWait = hasLine && turnEndsAt === null;
  const canPick = sale === "open" && !activeHold && !hasToWait;
  const seatsLeft = seatsById ? seatsLeftAt(seatsById.values(), serverNow) : "FREE";
  // People in the waiting room keep their place in line while held seats can still come back
  const hasOpened = sale === "open" || sale === "paused";
  const showWaitlist =
    hasOpened &&
    !activeHold &&
    !isHolding &&
    (hasToWait ? seatsLeft === "SOLD_OUT" : seatsLeft !== "FREE");
  // Also while there are free seats, because an offer has to be seen before it runs out
  const place = useWaitlistPlace(event.id, user !== null && hasOpened).data;
  const offer =
    user && place?.offer && Date.parse(place.offer.expiresAt) > serverNow ? place.offer : null;
  // The link in the email about a returned ticket ends with this
  const cameForOffer = new URLSearchParams(location.search).get("offer") === "waiting";
  const hasBoughtOffer = ownBookings.some((booking) => booking.fromWaitlist);
  const showOfferNotice =
    cameForOffer &&
    hasOpened &&
    !isSessionLoading &&
    (user === null || (place !== undefined && !offer && !hasBoughtOffer));

  function holdSeats(): void {
    if (!user) {
      // They are picked again when the visitor comes back from signing in
      saveSelection(event.id, pickedIds);
      void navigate("/sign-in", { state: { from: location.pathname } });
      return;
    }

    hold.mutate(pickedIds, {
      onSuccess: (booking) => {
        clearSavedSelection(event.id);
        void navigate(`/bookings/${booking.id}`);
      },
      onError: (error) => {
        picker.lose(describeHoldProblem(error).takenSeatIds);
        if (error instanceof ApiError && error.code === "SALES_PAUSED") {
          void queryClient.invalidateQueries({ queryKey: ["events", event.id] });
        }
        document.getElementById(HOLD_PANEL_ID)?.scrollIntoView({ block: "nearest" });
      },
    });
  }

  const button: HoldButton = hasLostSeats
    ? {
        // Nobody should hold fewer seats than they think, not even if they press the button in
        // the moment in which one of them is taken. So this press holds nothing.
        label:
          pickedSeats.length > 0
            ? `Go on with ${formatCount(pickedSeats.length, "seat")}`
            : "Pick other seats",
        isDisabled: false,
        onClick: picker.acceptLoss,
      }
    : {
        label: isHolding
          ? hold.failureCount > 0
            ? "Still trying"
            : "Holding your seats"
          : user
            ? "Hold seats for 10 minutes"
            : "Sign in to hold seats",
        isDisabled: pickedSeats.length === 0 || !canPick || isHolding || isSessionLoading,
        onClick: holdSeats,
      };
  const showMobileBar = (pickedSeats.length > 0 || hasLostSeats) && !activeHold && !hasToWait;

  return (
    <Container className={cn("flex flex-col gap-10 pt-16", showMobileBar && "pb-36 lg:pb-0")}>
      <EventDetails event={event} sale={sale} />

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          {seatsById ? (
            <SeatMap
              sections={picker.sections}
              seatsById={seatsById}
              tierLabels={tierLabels}
              serverNow={serverNow}
              selectedIds={picker.selectedIds}
              ownSeatIds={ownSeatIds}
              connection={picker.connection}
              canPick={canPick}
              onToggle={toggleSeat}
            />
          ) : picker.connection === "reconnecting" ? (
            <StateMessage
              role="alert"
              icon={WarningCircleIcon}
              title="The seat map could not be loaded"
              description="Your internet connection may have dropped, or the server may be busy. We keep trying, and the map shows up as soon as it works."
              action={
                <Button variant="secondary" onClick={picker.reconnect}>
                  Try now
                </Button>
              }
            />
          ) : (
            <SeatMapSkeleton />
          )}
        </div>

        <div className="flex flex-col gap-6 lg:col-span-4">
          {offer && <TicketOffer eventId={event.id} offer={offer} serverNow={serverNow} />}
          {showOfferNotice && <OfferLinkNotice isSignedIn={user !== null} />}
          {offer && (showWaitlist || activeHold?.fromWaitlist) ? null : showWaitlist ? (
            <WaitlistPanel eventId={event.id} serverNow={serverNow} />
          ) : event.waitingRoom && hasToWait && !activeHold && !isHolding ? (
            <WaitingRoomNotice
              eventId={event.id}
              opensAt={event.waitingRoom.opensAt}
              timeZone={event.timeZone}
              room={room}
              serverNow={serverNow}
            />
          ) : (
            <HoldPanel
              seats={pickedSeats}
              totalLabel={totalLabel}
              ticketLimit={event.ticketLimit}
              notice={notice}
              problem={problem}
              activeHold={
                activeHold && { bookingId: activeHold.id, seatCount: activeHold.seats.length }
              }
              timeToPick={
                hasLine && turnEndsAt !== null && !activeHold
                  ? formatCountdown(turnEndsAt - serverNow)
                  : undefined
              }
              button={button}
              onRemove={toggleSeat}
            />
          )}
        </div>
      </div>

      {showMobileBar && (
        <MobileHoldBar
          seatCount={pickedSeats.length}
          totalLabel={totalLabel}
          notice={notice}
          button={button}
        />
      )}
    </Container>
  );
}

function EventPageSkeleton() {
  return (
    <Container className="flex flex-col gap-10 pt-16">
      <div role="status" aria-label="Loading the event" className="flex flex-col gap-4">
        <Skeleton className="h-6 w-24 rounded-full" />
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-6 w-full md:w-1/2" />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <SeatMapSkeleton />
        </div>
        <Skeleton className="h-64 rounded-2xl lg:col-span-4" />
      </div>
    </Container>
  );
}

export function EventPage() {
  const { id = "" } = useParams();
  const event = useEvent(id);
  usePageTitle(event.data?.title);

  if (event.isPending) return <EventPageSkeleton />;

  if (event.isError) {
    const isMissing = event.error instanceof ApiError && event.error.status === 404;
    return (
      <Container className="pt-16">
        {isMissing ? (
          <StateMessage
            icon={CalendarXIcon}
            title="This event does not exist"
            description="It may have been removed, or the link may be wrong. Have a look at the events that are coming up."
            action={<ButtonLink to="/events">Browse events</ButtonLink>}
          />
        ) : (
          <StateMessage
            role="alert"
            icon={WarningCircleIcon}
            title="The event could not be loaded"
            description={event.error.message}
            action={
              <Button variant="secondary" onClick={() => void event.refetch()}>
                Try again
              </Button>
            }
          />
        )}
      </Container>
    );
  }

  // The key gives every event its own seat map and selection
  return <EventContent key={event.data.id} event={event.data} />;
}

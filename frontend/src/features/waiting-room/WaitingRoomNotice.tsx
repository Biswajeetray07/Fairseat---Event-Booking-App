import { ButtonLink } from "../../components/ui/ButtonLink";
import { formatCountdown, formatDateTime, formatNumber } from "../../lib/format";
import { statusAt } from "./turn";
import type { WaitingRoom } from "./waiting-room.types";

interface WaitingRoomNoticeProps {
  eventId: string;
  opensAt: string;
  /** Of the venue. */
  timeZone: string;
  /** Undefined for visitors, and until it has been loaded. */
  room: WaitingRoom | undefined;
  serverNow: number;
}

function describe({ room, opensAt, timeZone, serverNow }: WaitingRoomNoticeProps): {
  text: string;
  button: string;
} {
  const status = room && statusAt(room, serverNow);

  if (status === "INVITED" && room?.expiresAt) {
    const timeLeft = formatCountdown(Date.parse(room.expiresAt) - serverNow);
    return { text: `It is your turn. Come in within ${timeLeft}.`, button: "Come in" };
  }
  if (status === "WAITING") {
    const ahead = room?.peopleAhead;
    return {
      text:
        ahead === null || ahead === undefined
          ? "You are in the waiting room. You get a random place in line when ticket sales open."
          : ahead === 0
            ? "You are next in line."
            : `You are in line, with ${formatNumber(ahead)} ahead of you.`,
      button: "Back to the waiting room",
    };
  }
  if (serverNow < Date.parse(opensAt)) {
    return {
      text: `This event has a waiting room, so nobody wins by clicking faster. It opens on ${formatDateTime(opensAt, timeZone)}, an hour before ticket sales.`,
      button: "See the waiting room",
    };
  }
  return {
    text: "Buyers are let in a few at a time. Join the waiting room, and pick your seats when it is your turn.",
    button: "Go to the waiting room",
  };
}

/** Takes the place of the list of picked seats until it is the visitor's turn. */
export function WaitingRoomNotice(props: WaitingRoomNoticeProps) {
  const { text, button } = describe(props);

  return (
    <aside
      aria-labelledby="waiting-room-notice-title"
      className="flex flex-col gap-6 rounded-2xl border border-line bg-surface p-4 shadow-soft md:p-6 lg:sticky lg:top-24"
    >
      <div className="flex flex-col gap-2">
        <h2 id="waiting-room-notice-title" className="heading-6">
          Waiting room
        </h2>
        <p className="body-6 text-ink-secondary">{text}</p>
      </div>
      <ButtonLink to={`/events/${props.eventId}/waiting-room`}>{button}</ButtonLink>
    </aside>
  );
}

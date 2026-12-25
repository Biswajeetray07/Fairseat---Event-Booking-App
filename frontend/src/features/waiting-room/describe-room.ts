import { formatCountdown, formatDateTime, formatNumber } from "../../lib/format";
import type { WaitingRoom, WaitingRoomStatus } from "./waiting-room.types";

export interface RoomDescription {
  title: string;
  text: string;
  /** The one big number of the page. */
  figure?: { label: string; value: string; isTimer: boolean };
}

interface RoomSituation {
  room: WaitingRoom;
  status: WaitingRoomStatus;
  /** How many people are ahead right now. Null without a place. */
  ahead: number | null;
  isSoldOut: boolean;
  serverNow: number;
  /** Of the venue. */
  timeZone: string;
}

/** Says in plain words what is going on and what to do next. */
export function describeRoom(situation: RoomSituation): RoomDescription {
  const { room, status, ahead, isSoldOut, serverNow, timeZone } = situation;
  const timer = (label: string, end: string) => ({
    label,
    value: formatCountdown(Date.parse(end) - serverNow),
    isTimer: true,
  });

  if (status === "INVITED" && room.expiresAt) {
    return {
      figure: timer("Time left to come in", room.expiresAt),
      title: "It is your turn",
      text: "Come in now to pick your seats. If the time runs out, the next person in line gets your place.",
    };
  }
  if (status === "INSIDE" && room.expiresAt) {
    return {
      figure: timer("Time left to pick seats", room.expiresAt),
      title: "You are in",
      text: "Pick your seats and hold them before the time runs out. After that you have 10 minutes to pay.",
    };
  }
  if (isSoldOut) {
    return {
      title: "This event is sold out",
      text: "Every seat has been paid for, so nobody else can come in. The page of the event has a waitlist for returned tickets.",
    };
  }

  const salesAreOpen = serverNow >= Date.parse(room.salesOpenAt);
  switch (status) {
    case "WAITING":
      if (!salesAreOpen) {
        return {
          figure: timer("Ticket sales open in", room.salesOpenAt),
          title: "You are in the waiting room",
          text: "When ticket sales open, everyone who is here gets a random place in line. Joining early or reloading this page does not change your chances.",
        };
      }
      if (ahead === null) {
        return {
          title: "Getting your place in line",
          text: "Ticket sales are open and the places are being given out. This page updates by itself.",
        };
      }
      return {
        figure: { label: "People ahead of you", value: formatNumber(ahead), isTimer: false },
        title: ahead === 0 ? "You are next" : "You are in line",
        text: "Keep this page open. When it is your turn, you have 2 minutes to come in, and the title of this tab tells you.",
      };
    case "MISSED_TURN":
      return {
        title: "You missed your turn",
        text: "You did not come in within 2 minutes, so your place went to the next person. You can join again at the back of the line.",
      };
    case "TIME_OVER":
      return {
        title: "Your time to pick seats is over",
        text: "If you are holding seats, you can still pay for them under My bookings. To pick others, join again at the back of the line.",
      };
    case "LEFT":
      return {
        title: "You are not in line any more",
        text: "Your turn ends when you leave or when you have paid. If you want more tickets, you can join again at the back of the line.",
      };
    default:
      break;
  }

  if (serverNow < Date.parse(room.opensAt)) {
    return {
      title: "The waiting room is not open yet",
      text: `It opens on ${formatDateTime(room.opensAt, timeZone)}, an hour before ticket sales. There is no need to be here early, because the places in line are random.`,
    };
  }
  return salesAreOpen
    ? {
        title: "Join the line",
        text: "Ticket sales are open. You join at the back of the line and move up as others finish.",
      }
    : {
        title: "Join the waiting room",
        text: `Ticket sales open on ${formatDateTime(room.salesOpenAt, timeZone)}. Everyone who is here by then gets a random place in line, so it does not matter who came first.`,
      };
}

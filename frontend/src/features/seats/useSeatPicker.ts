import { useCallback, useEffect, useReducer, useState } from "react";
import { openLiveStream } from "../../lib/live-stream";
import { buildSections, type SeatSection } from "./seat-layout";
import { clearSavedSelection, loadSavedSelection } from "./saved-selection";
import type { Seat, SeatChange, SeatSnapshot } from "./seats.types";

// The live seats of one event, and the seats the visitor has picked. They share one state,
// because a picked seat must be dropped the moment someone else takes it.

export type Connection = "connecting" | "live" | "reconnecting";

interface PickerState {
  connection: Connection;
  /** Null until the first full list of seats has arrived. */
  seatsById: Map<number, Seat> | null;
  sections: SeatSection[];
  selectedIds: ReadonlySet<number>;
  /** Picked seats that someone else has taken since. They stay here until the visitor has seen it. */
  lostIds: number[];
  /** The visitor tried to pick more seats than one person may have. */
  hitLimit: boolean;
}

type PickerAction =
  | { type: "snapshot"; snapshot: SeatSnapshot }
  | { type: "changes"; changes: SeatChange[] }
  | { type: "connection"; connection: Connection }
  | { type: "toggle"; id: number; limit: number }
  | { type: "lose"; ids: number[] }
  | { type: "accept-loss" };

function initialState(eventId: string): PickerState {
  return {
    connection: "connecting",
    seatsById: null,
    sections: [],
    selectedIds: new Set(loadSavedSelection(eventId)),
    lostIds: [],
    hitLimit: false,
  };
}

/** Takes seats that someone else now has out of the visitor's selection. */
function dropTakenSeats(
  state: PickerState,
  takenIds: number[],
): Pick<PickerState, "selectedIds" | "lostIds"> {
  const lost = takenIds.filter((id) => state.selectedIds.has(id));
  if (lost.length === 0) return { selectedIds: state.selectedIds, lostIds: state.lostIds };

  return {
    selectedIds: new Set([...state.selectedIds].filter((id) => !lost.includes(id))),
    lostIds: [...state.lostIds, ...lost],
  };
}

function reducer(state: PickerState, action: PickerAction): PickerState {
  switch (action.type) {
    // Arrives on every new connection, so it replaces whatever we had
    case "snapshot": {
      const { seats } = action.snapshot;
      const seatsById = new Map(seats.map((seat) => [seat.id, seat]));
      const takenIds = seats.filter((seat) => seat.status !== "AVAILABLE").map((seat) => seat.id);
      return {
        ...state,
        connection: "live",
        seatsById,
        sections: buildSections(seats),
        ...dropTakenSeats(state, takenIds),
      };
    }

    case "changes": {
      if (!state.seatsById) return state;

      const seatsById = new Map(state.seatsById);
      const takenIds: number[] = [];
      for (const change of action.changes) {
        const seat = seatsById.get(change.id);
        // Messages can arrive out of order, so an older version must not win
        if (!seat || change.version <= seat.version) continue;

        seatsById.set(change.id, { ...seat, ...change });
        if (change.status !== "AVAILABLE") takenIds.push(change.id);
      }
      return { ...state, seatsById, ...dropTakenSeats(state, takenIds) };
    }

    case "connection":
      return { ...state, connection: action.connection };

    case "toggle": {
      const selectedIds = new Set(state.selectedIds);
      if (selectedIds.delete(action.id)) return { ...state, selectedIds, hitLimit: false };
      if (selectedIds.size >= action.limit) return { ...state, hitLimit: true };

      selectedIds.add(action.id);
      // It may be a lost seat that became free again
      const lostIds = state.lostIds.filter((id) => id !== action.id);
      return { ...state, selectedIds, lostIds, hitLimit: false };
    }

    case "lose":
      return { ...state, ...dropTakenSeats(state, action.ids) };

    case "accept-loss":
      return { ...state, lostIds: [] };
  }
}

/**
 * Connects to the event's live seat stream and keeps track of the visitor's selection.
 * `limit` is the most seats one person may pick.
 */
export function useSeatPicker(eventId: string, limit: number) {
  const [state, dispatch] = useReducer(reducer, eventId, initialState);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Every new connection starts with a fresh snapshot
    return openLiveStream(`/api/events/${eventId}/seats/stream`, {
      handlers: {
        snapshot: (json) =>
          dispatch({ type: "snapshot", snapshot: JSON.parse(json) as SeatSnapshot }),
        changes: (json) => dispatch({ type: "changes", changes: JSON.parse(json) as SeatChange[] }),
      },
      onBreak: () => dispatch({ type: "connection", connection: "reconnecting" }),
    });
  }, [eventId, attempt]);

  const toggle = useCallback(
    (id: number) => {
      clearSavedSelection(eventId);
      dispatch({ type: "toggle", id, limit });
    },
    [eventId, limit],
  );

  /** For when the server says that seats are gone before the live map does. */
  const lose = useCallback((ids: number[]) => dispatch({ type: "lose", ids }), []);
  const acceptLoss = useCallback(() => dispatch({ type: "accept-loss" }), []);

  const reconnect = useCallback(() => {
    dispatch({ type: "connection", connection: "connecting" });
    setAttempt((count) => count + 1);
  }, []);

  return { ...state, toggle, lose, acceptLoss, reconnect };
}

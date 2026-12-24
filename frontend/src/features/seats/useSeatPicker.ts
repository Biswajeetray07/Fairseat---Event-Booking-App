import { useCallback, useEffect, useReducer, useState } from "react";
import { apiUrl } from "../../lib/api";
import { buildSections, type SeatSection } from "./seat-layout";
import { clearSavedSelection, loadSavedSelection } from "./saved-selection";
import type { Seat, SeatChange, SeatSnapshot } from "./seats.types";

// The live seats of one event, and the seats the visitor has picked. They share one state,
// because a picked seat must be dropped the moment someone else takes it.

export type Connection = "connecting" | "live" | "reconnecting" | "failed";

interface PickerState {
  connection: Connection;
  /** Null until the first full list of seats has arrived. */
  seatsById: Map<number, Seat> | null;
  sections: SeatSection[];
  /** Add this to the device's clock to get the server's time. */
  clockOffset: number;
  selectedIds: ReadonlySet<number>;
  /** Seats the visitor had picked that someone else has taken since. */
  lostIds: number[];
  /** The visitor tried to pick more seats than one person may have. */
  hitLimit: boolean;
}

type PickerAction =
  | { type: "snapshot"; snapshot: SeatSnapshot; receivedAt: number }
  | { type: "changes"; changes: SeatChange[] }
  | { type: "connection"; connection: Connection }
  | { type: "toggle"; id: number; limit: number }
  | { type: "remove"; ids: number[] };

function initialState(eventId: string): PickerState {
  return {
    connection: "connecting",
    seatsById: null,
    sections: [],
    clockOffset: 0,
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
      const { seats, serverTime } = action.snapshot;
      const seatsById = new Map(seats.map((seat) => [seat.id, seat]));
      const takenIds = seats.filter((seat) => seat.status !== "AVAILABLE").map((seat) => seat.id);
      return {
        ...state,
        connection: "live",
        seatsById,
        sections: buildSections(seats),
        clockOffset: Date.parse(serverTime) - action.receivedAt,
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
      if (selectedIds.delete(action.id)) {
        return { ...state, selectedIds, lostIds: [], hitLimit: false };
      }
      if (selectedIds.size >= action.limit) return { ...state, hitLimit: true };

      selectedIds.add(action.id);
      return { ...state, selectedIds, lostIds: [], hitLimit: false };
    }

    case "remove": {
      const selectedIds = new Set(state.selectedIds);
      for (const id of action.ids) selectedIds.delete(id);
      return { ...state, selectedIds, lostIds: [], hitLimit: false };
    }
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
    // The browser reconnects by itself, and the server then sends a fresh snapshot
    const source = new EventSource(apiUrl(`/api/events/${eventId}/seats/stream`));

    source.addEventListener("snapshot", (message) => {
      const snapshot = JSON.parse(message.data) as SeatSnapshot;
      dispatch({ type: "snapshot", snapshot, receivedAt: Date.now() });
    });
    source.addEventListener("changes", (message) => {
      dispatch({ type: "changes", changes: JSON.parse(message.data) as SeatChange[] });
    });
    source.addEventListener("error", () => {
      // CLOSED means the server refused, and the browser will not try again
      const hasGivenUp = source.readyState === EventSource.CLOSED;
      dispatch({ type: "connection", connection: hasGivenUp ? "failed" : "reconnecting" });
    });

    return () => source.close();
  }, [eventId, attempt]);

  const toggle = useCallback(
    (id: number) => {
      clearSavedSelection(eventId);
      dispatch({ type: "toggle", id, limit });
    },
    [eventId, limit],
  );

  const remove = useCallback((ids: number[]) => dispatch({ type: "remove", ids }), []);

  const reconnect = useCallback(() => {
    dispatch({ type: "connection", connection: "connecting" });
    setAttempt((count) => count + 1);
  }, []);

  return { ...state, toggle, remove, reconnect };
}

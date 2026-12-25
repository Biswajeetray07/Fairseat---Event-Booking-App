import { WarningCircleIcon } from "@phosphor-icons/react";
import { Button } from "../../components/ui/Button";
import { StateMessage } from "../../components/ui/StateMessage";
import { useNow } from "../../hooks/useNow";
import { SeatMap } from "../seats/SeatMap";
import { SeatMapSkeleton } from "../seats/SeatMapSkeleton";
import { useSeatPicker } from "../seats/useSeatPicker";

const NO_SEATS: ReadonlySet<number> = new Set();
const NO_LABELS = new Map<string, string>();

/** The live seat map of a run, only for watching. */
export function DemoSeatMap({ eventId }: { eventId: string }) {
  const { seatsById, sections, connection, toggle, reconnect } = useSeatPicker(eventId, 0);
  const serverNow = useNow();

  if (!seatsById) {
    if (connection !== "reconnecting") return <SeatMapSkeleton />;
    return (
      <StateMessage
        role="alert"
        icon={WarningCircleIcon}
        title="The seat map could not be loaded"
        description="The rush goes on without it. We keep trying to open the map."
        action={
          <Button variant="secondary" onClick={reconnect}>
            Try now
          </Button>
        }
      />
    );
  }
  return (
    <SeatMap
      title="Every seat, live"
      isWatching
      sections={sections}
      seatsById={seatsById}
      tierLabels={NO_LABELS}
      serverNow={serverNow}
      selectedIds={NO_SEATS}
      ownSeatIds={NO_SEATS}
      connection={connection}
      canPick={false}
      onToggle={toggle}
    />
  );
}

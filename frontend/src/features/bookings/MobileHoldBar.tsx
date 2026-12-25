import { Button } from "../../components/ui/Button";
import { formatCount } from "../../lib/format";
import type { HoldButton } from "./HoldPanel";

interface MobileHoldBarProps {
  seatCount: number;
  totalLabel: string;
  /** The panel shows it too, but nobody sees that while they look at the map. */
  notice?: string;
  button: HoldButton;
}

/** Keeps the total and the main button in reach on small screens, where the panel is far down. */
export function MobileHoldBar({ seatCount, totalLabel, notice, button }: MobileHoldBarProps) {
  return (
    <div className="fixed inset-x-4 bottom-4 z-30 flex flex-col gap-2 rounded-2xl border border-line bg-surface/90 py-2 pr-2 pl-4 backdrop-blur-md lg:hidden">
      {/* Screen readers already hear it from the panel */}
      {notice && (
        <p aria-hidden="true" className="caption-2 pt-1 pr-2 text-ink">
          {notice}
        </p>
      )}
      <div className="flex items-center justify-between gap-4">
        <p className="flex flex-col">
          <span className="body-4">{formatCount(seatCount, "seat")}</span>
          <span className="caption-2 text-ink-secondary tabular-nums">{totalLabel}</span>
        </p>
        <Button disabled={button.isDisabled} onClick={button.onClick}>
          {button.label}
        </Button>
      </div>
    </div>
  );
}

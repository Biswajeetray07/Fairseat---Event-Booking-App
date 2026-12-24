import { Button } from "../../components/ui/Button";
import { formatCount } from "../../lib/format";
import type { HoldButton } from "./HoldPanel";

interface MobileHoldBarProps {
  seatCount: number;
  totalLabel: string;
  button: HoldButton;
}

/** Keeps the total and the main button in reach on small screens, where the panel is far down. */
export function MobileHoldBar({ seatCount, totalLabel, button }: MobileHoldBarProps) {
  return (
    <div className="fixed inset-x-4 bottom-4 z-30 flex items-center justify-between gap-4 rounded-2xl border border-line bg-surface/90 py-2 pr-2 pl-4 backdrop-blur-md lg:hidden">
      <p className="flex flex-col">
        <span className="body-4">{formatCount(seatCount, "seat")}</span>
        <span className="caption-2 text-ink-secondary tabular-nums">{totalLabel}</span>
      </p>
      <Button disabled={button.isDisabled} onClick={button.onClick}>
        {button.label}
      </Button>
    </div>
  );
}

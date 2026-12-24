import type { ReactNode } from "react";
import { cn } from "../../lib/cn";

type BadgeTone = "neutral" | "warning";

const TONES: Record<BadgeTone, string> = {
  neutral: "bg-surface-muted text-ink-secondary",
  warning: "bg-warning-subtle text-warning",
};

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: BadgeTone }) {
  return (
    <span
      className={cn("caption-4 inline-flex items-center gap-1 rounded-full px-2 py-1", TONES[tone])}
    >
      {children}
    </span>
  );
}

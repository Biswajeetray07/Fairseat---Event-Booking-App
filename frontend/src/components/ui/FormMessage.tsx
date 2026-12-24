import { CheckCircleIcon, InfoIcon, WarningCircleIcon, type Icon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn";

type FormMessageTone = "error" | "success" | "info";

const TONES: Record<FormMessageTone, { icon: Icon; className: string }> = {
  error: { icon: WarningCircleIcon, className: "border-danger bg-danger-subtle text-danger" },
  success: { icon: CheckCircleIcon, className: "border-success bg-success-subtle text-success" },
  info: { icon: InfoIcon, className: "border-line bg-surface-subtle text-ink-secondary" },
};

/** A message about a whole form. Screen readers announce errors at once. */
export function FormMessage({ tone, children }: { tone: FormMessageTone; children: ReactNode }) {
  const { icon: ToneIcon, className } = TONES[tone];

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("body-5 flex items-start gap-2 rounded-xl border px-3 py-2", className)}
    >
      <ToneIcon size={20} className="shrink-0" aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}

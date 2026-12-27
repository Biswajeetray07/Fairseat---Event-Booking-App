import { cn } from "../../lib/cn";

export type ButtonVariant = "primary" | "secondary" | "inverted";
export type ButtonSize = "lg" | "md" | "sm";

// A button is a pill. It gets a little smaller while it is pressed, so a press is felt at once,
// before the page has done anything.
const BASE =
  "inline-flex items-center justify-center gap-2 rounded-full whitespace-nowrap select-none transition duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-action text-ink-inverted shadow-button hover:bg-action-hover",
  secondary:
    "border border-line bg-surface text-ink shadow-xs hover:border-line-strong hover:bg-surface-subtle",
  /** For dark backgrounds. */
  inverted: "bg-surface text-ink shadow-xs hover:bg-surface-muted",
};

const SIZES: Record<ButtonSize, string> = {
  /** For the one main action at the top of a page. */
  lg: "button-md min-h-12 px-6 py-3",
  md: "button-md min-h-10 px-4 py-2",
  sm: "button-sm min-h-9 px-4 py-2",
};

/** Shared by Button and ButtonLink, so both always look the same. */
export function buttonClasses(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  className?: string,
): string {
  return cn(BASE, VARIANTS[variant], SIZES[size], className);
}

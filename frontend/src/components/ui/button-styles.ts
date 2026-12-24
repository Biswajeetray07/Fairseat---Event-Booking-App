import { cn } from "../../lib/cn";

export type ButtonVariant = "primary" | "secondary" | "inverted";
export type ButtonSize = "md" | "sm";

const BASE =
  "inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 whitespace-nowrap transition active:scale-98 disabled:pointer-events-none disabled:opacity-50";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-action text-ink-inverted hover:bg-action-hover",
  secondary: "border border-line bg-surface text-ink hover:bg-surface-muted",
  /** For dark backgrounds. */
  inverted: "bg-surface text-ink hover:bg-surface-muted",
};

const SIZES: Record<ButtonSize, string> = {
  md: "button-md",
  sm: "button-sm",
};

/** Shared by Button and ButtonLink, so both always look the same. */
export function buttonClasses(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  className?: string,
): string {
  return cn(BASE, VARIANTS[variant], SIZES[size], className);
}

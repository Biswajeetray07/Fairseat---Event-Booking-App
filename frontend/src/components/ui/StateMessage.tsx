import type { Icon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

interface StateMessageProps {
  icon: Icon;
  title: string;
  description: string;
  /** What the visitor can do next, such as a "Try again" button. */
  action?: ReactNode;
  /** "alert" makes screen readers announce it at once. Use it for errors. */
  role?: "alert" | "status";
}

/** Fills the space where content would be: nothing to show yet, or it could not be loaded. */
export function StateMessage({
  icon: IconComponent,
  title,
  description,
  action,
  role,
}: StateMessageProps) {
  return (
    <div
      role={role}
      className="flex flex-col items-center gap-4 rounded-2xl border border-line bg-surface-subtle px-6 py-16 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-xl bg-surface-muted text-ink-secondary">
        <IconComponent size={24} aria-hidden="true" />
      </span>
      <div className="flex max-w-md flex-col gap-2">
        <h2 className="heading-6">{title}</h2>
        <p className="body-3 text-ink-secondary">{description}</p>
      </div>
      {action}
    </div>
  );
}

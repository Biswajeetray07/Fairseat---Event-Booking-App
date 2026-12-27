import type { Icon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Figure, type FigureName } from "./Figure";

interface StateMessageProps {
  /** Shown until the drawing has loaded. */
  icon: Icon;
  /**
   * The line drawing above the text. Without one, an error gets the plug that is not in its
   * socket, and everything else the question mark.
   */
  figure?: FigureName;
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
  figure,
  title,
  description,
  action,
  role,
}: StateMessageProps) {
  return (
    <div
      role={role}
      className="flex flex-col items-center gap-4 rounded-2xl border border-line bg-surface-subtle px-6 py-12 text-center"
    >
      <Figure
        name={figure ?? (role === "alert" ? "plug" : "query")}
        tone="subtle"
        fallback={
          <span className="flex size-12 items-center justify-center rounded-xl border border-line bg-surface text-ink-secondary shadow-xs">
            <IconComponent size={24} aria-hidden="true" />
          </span>
        }
      />
      <div className="flex max-w-md flex-col gap-2">
        <h2 className="heading-6">{title}</h2>
        <p className="body-3 text-ink-secondary">{description}</p>
      </div>
      {action}
    </div>
  );
}

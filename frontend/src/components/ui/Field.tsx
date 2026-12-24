import { WarningCircleIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { fieldMessageId } from "./field-styles";

export interface FieldProps {
  label: string;
  /** Shown in place of the hint, and marks the field as wrong. */
  error?: string;
  hint?: string;
}

interface FieldFrameProps extends FieldProps {
  /** The ID of the input, select or text area inside. */
  id: string;
  children: ReactNode;
}

/** The label above a form control, and the error or hint below it. */
export function FieldFrame({ id, label, error, hint, children }: FieldFrameProps) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="title-4">
        {label}
      </label>
      {children}
      {(error ?? hint) && (
        <p
          id={fieldMessageId(id, error, hint)}
          className={cn(
            "caption-2 flex items-start gap-1",
            error ? "text-danger" : "text-ink-tertiary",
          )}
        >
          {/* An icon as well, so the error does not depend on colour alone */}
          {error && <WarningCircleIcon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

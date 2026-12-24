import { WarningCircleIcon } from "@phosphor-icons/react";
import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "../../lib/cn";

export interface TextFieldProps extends Omit<ComponentProps<"input">, "id"> {
  label: string;
  /** Shown in place of the hint, and marks the field as wrong. */
  error?: string;
  hint?: string;
  /** Something on top of the right end of the field, such as a "show password" button. */
  trailing?: ReactNode;
}

export function TextField({ label, error, hint, trailing, className, ...props }: TextFieldProps) {
  const id = useId();
  const messageId = `${id}-message`;
  const message = error ?? hint;

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="title-4">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={message ? messageId : undefined}
          className={cn(
            "body-3 w-full rounded-lg border border-line-control bg-surface px-3 py-2 text-ink transition-colors placeholder:text-ink-tertiary hover:border-ink-secondary aria-invalid:border-danger",
            trailing ? "pr-10" : undefined,
            className,
          )}
          {...props}
        />
        {trailing}
      </div>
      {message && (
        <p
          id={messageId}
          className={cn(
            "caption-2 flex items-start gap-1",
            error ? "text-danger" : "text-ink-tertiary",
          )}
        >
          {/* An icon as well, so the error does not depend on colour alone */}
          {error && <WarningCircleIcon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
          {message}
        </p>
      )}
    </div>
  );
}

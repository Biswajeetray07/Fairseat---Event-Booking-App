import { CaretDownIcon } from "@phosphor-icons/react";
import { useId, type ComponentProps } from "react";
import { cn } from "../../lib/cn";
import { FieldFrame, type FieldProps } from "./Field";
import { CONTROL, fieldMessageId } from "./field-styles";

type SelectFieldProps = FieldProps & Omit<ComponentProps<"select">, "id">;

/** A list to choose one value from. Give it <option> elements. */
export function SelectField({ label, error, hint, className, ...props }: SelectFieldProps) {
  const id = useId();

  return (
    <FieldFrame id={id} label={label} error={error} hint={hint}>
      <div className="relative">
        <select
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={fieldMessageId(id, error, hint)}
          className={cn(CONTROL, "appearance-none pr-10", className)}
          {...props}
        />
        <CaretDownIcon
          size={16}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-secondary"
        />
      </div>
    </FieldFrame>
  );
}

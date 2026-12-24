import { useId, type ComponentProps } from "react";
import { cn } from "../../lib/cn";
import { FieldFrame, type FieldProps } from "./Field";
import { CONTROL, fieldMessageId } from "./field-styles";

type TextAreaFieldProps = FieldProps & Omit<ComponentProps<"textarea">, "id">;

export function TextAreaField({ label, error, hint, className, ...props }: TextAreaFieldProps) {
  const id = useId();

  return (
    <FieldFrame id={id} label={label} error={error} hint={hint}>
      <textarea
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={fieldMessageId(id, error, hint)}
        className={cn(CONTROL, className)}
        {...props}
      />
    </FieldFrame>
  );
}

import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import { FieldFrame, type FieldProps } from "./Field";
import { CONTROL, fieldMessageId } from "./field-styles";

export interface TextFieldProps extends FieldProps, Omit<ComponentProps<"input">, "id"> {
  /** Something on top of the right end of the field, such as a "show password" button. */
  trailing?: ReactNode;
}

export function TextField({ label, error, hint, trailing, className, ...props }: TextFieldProps) {
  const id = useId();

  return (
    <FieldFrame id={id} label={label} error={error} hint={hint}>
      <div className="relative">
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={fieldMessageId(id, error, hint)}
          className={cn(CONTROL, trailing ? "pr-10" : undefined, className)}
          {...props}
        />
        {trailing}
      </div>
    </FieldFrame>
  );
}

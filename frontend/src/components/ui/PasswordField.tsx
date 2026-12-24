import { EyeIcon, EyeSlashIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { TextField, type TextFieldProps } from "./TextField";

/** A password field with a button that shows what was typed. */
export function PasswordField(props: Omit<TextFieldProps, "type" | "trailing">) {
  const [isVisible, setIsVisible] = useState(false);

  return (
    <TextField
      type={isVisible ? "text" : "password"}
      trailing={
        <button
          type="button"
          aria-label={isVisible ? "Hide password" : "Show password"}
          aria-pressed={isVisible}
          onClick={() => setIsVisible((visible) => !visible)}
          className="absolute top-1 right-1 flex size-8 items-center justify-center rounded-sm text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink"
        >
          {isVisible ? (
            <EyeSlashIcon size={20} aria-hidden="true" />
          ) : (
            <EyeIcon size={20} aria-hidden="true" />
          )}
        </button>
      }
      {...props}
    />
  );
}

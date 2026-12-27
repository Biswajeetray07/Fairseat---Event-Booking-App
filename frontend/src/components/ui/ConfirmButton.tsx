import { useId, useState, type ReactNode } from "react";
import { Button } from "./Button";
import type { ButtonVariant } from "./button-styles";

interface ConfirmButtonProps {
  label: string;
  variant?: ButtonVariant;
  /** Says what happens, in case the first press was an accident. */
  question: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  busyLabel: string;
  isBusy: boolean;
  disabled?: boolean;
  onConfirm: () => void;
}

/** For actions that cannot be undone, or that cost something. They take a second press. */
export function ConfirmButton({
  label,
  variant = "secondary",
  question,
  confirmLabel,
  cancelLabel,
  busyLabel,
  isBusy,
  disabled = false,
  onConfirm,
}: ConfirmButtonProps) {
  const questionId = useId();
  const [isAsking, setIsAsking] = useState(false);
  const [wasCancelled, setWasCancelled] = useState(false);

  if (!isAsking) {
    return (
      <Button
        key="ask"
        variant={variant}
        disabled={disabled}
        // The focus goes back to where it was before the question
        autoFocus={wasCancelled}
        onClick={() => setIsAsking(true)}
      >
        {label}
      </Button>
    );
  }
  return (
    <div
      role="group"
      aria-labelledby={questionId}
      className="flex w-full animate-settle flex-col gap-3 rounded-2xl border border-line bg-surface-subtle p-4 motion-reduce:animate-fade-in"
    >
      <p id={questionId} className="body-5">
        {question}
      </p>
      {/* "No" comes first, so a double click on the button before does no harm */}
      <div className="flex flex-wrap gap-2">
        <Button
          key="cancel"
          variant="secondary"
          disabled={isBusy}
          autoFocus
          onClick={() => {
            setWasCancelled(true);
            setIsAsking(false);
          }}
        >
          {cancelLabel}
        </Button>
        <Button disabled={disabled || isBusy} onClick={onConfirm}>
          {isBusy ? busyLabel : confirmLabel}
        </Button>
      </div>
    </div>
  );
}

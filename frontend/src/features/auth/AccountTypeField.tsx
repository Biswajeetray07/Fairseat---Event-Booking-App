import { CheckCircleIcon } from "@phosphor-icons/react";
import type { AccountType } from "./auth.types";

const ACCOUNT_TYPES: { value: AccountType; label: string; description: string }[] = [
  { value: "BUYER", label: "Buy tickets", description: "Pick seats and pay for them" },
  { value: "ORGANIZER", label: "Organize events", description: "Create events and sell seats" },
];

interface AccountTypeFieldProps {
  value: AccountType;
  onChange: (value: AccountType) => void;
}

/** Two large radio buttons. The chosen one also gets a tick, not only a darker border. */
export function AccountTypeField({ value, onChange }: AccountTypeFieldProps) {
  return (
    <fieldset>
      <legend className="title-4 mb-2">What would you like to do?</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {ACCOUNT_TYPES.map((type) => (
          <label
            key={type.value}
            className="relative flex cursor-pointer flex-col gap-1 rounded-xl border border-line-control p-3 transition-colors hover:bg-surface-subtle has-[:checked]:border-ink has-[:checked]:bg-surface-subtle has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent"
          >
            <input
              type="radio"
              name="role"
              value={type.value}
              checked={value === type.value}
              onChange={() => onChange(type.value)}
              className="peer sr-only"
            />
            <span className="body-4">{type.label}</span>
            <span className="caption-2 text-ink-secondary">{type.description}</span>
            <CheckCircleIcon
              size={20}
              weight="fill"
              aria-hidden="true"
              className="absolute top-3 right-3 opacity-0 transition-opacity peer-checked:opacity-100"
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

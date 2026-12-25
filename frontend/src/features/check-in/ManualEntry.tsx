import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { TextField } from "../../components/ui/TextField";

interface ManualEntryProps {
  disabled: boolean;
  onSubmit: (code: string) => void;
}

/** For a QR code that the camera cannot read. */
export function ManualEntry({ disabled, onSubmit }: ManualEntryProps) {
  const [code, setCode] = useState("");

  function submit(event: FormEvent): void {
    event.preventDefault();
    onSubmit(code.trim());
    setCode("");
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <TextField
        label="Type the code instead"
        hint="It is below the QR code on the ticket. Spaces and small letters are fine."
        value={code}
        onChange={(event) => setCode(event.target.value)}
        maxLength={200}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
      />
      <Button type="submit" variant="secondary" disabled={disabled || code.trim() === ""}>
        Check this code
      </Button>
    </form>
  );
}

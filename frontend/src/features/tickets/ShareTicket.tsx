import { CheckIcon, CopyIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { ConfirmButton } from "../../components/ui/ConfirmButton";
import { FormMessage } from "../../components/ui/FormMessage";
import { TextField } from "../../components/ui/TextField";
import { useNow } from "../../hooks/useNow";
import { errorMessage } from "../../lib/api-errors";
import { formatDateTime } from "../../lib/format";
import { useShareTicket, useStopSharing } from "./tickets.hooks";
import type { ShareLink, Ticket } from "./tickets.types";

function NewLink({ link }: { link: ShareLink }) {
  const [copyResult, setCopyResult] = useState<"copied" | "failed" | null>(null);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopyResult("copied");
    } catch {
      setCopyResult("failed");
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <TextField
        label="Link for your friend"
        value={link.url}
        readOnly
        // Selects all of it, for browsers that do not allow copying with a button
        onFocus={(event) => event.target.select()}
        hint="Send it only to the person who should get the ticket. They open it, sign in or create an account, and claim the ticket there. We cannot show the link again."
        error={copyResult === "failed" ? "Select the link and copy it yourself." : undefined}
      />
      <Button onClick={() => void copy()}>
        {copyResult === "copied" ? (
          <CheckIcon size={16} aria-hidden="true" />
        ) : (
          <CopyIcon size={16} aria-hidden="true" />
        )}
        <span aria-live="polite">{copyResult === "copied" ? "Copied" : "Copy the link"}</span>
      </Button>
    </div>
  );
}

/** Lets the owner give this ticket to a friend with a link that works once. */
export function ShareTicket({ ticket }: { ticket: Ticket }) {
  const now = useNow();
  const share = useShareTicket(ticket.id);
  const stopSharing = useStopSharing(ticket.id);

  if (Date.parse(ticket.event.startsAt) <= now) return null;

  const isShared = ticket.share !== null && Date.parse(ticket.share.expiresAt) > now;
  const isBusy = share.isPending || stopSharing.isPending;
  const error = share.error ?? stopSharing.error;

  function createLink(): void {
    stopSharing.reset();
    share.mutate();
  }

  function turnOff(): void {
    // Also takes the link off the page
    stopSharing.mutate(undefined, { onSuccess: () => share.reset() });
  }

  return (
    <section
      aria-labelledby="share-ticket-title"
      className="flex flex-col gap-6 rounded-3xl border border-line bg-surface p-6"
    >
      <div className="flex flex-col gap-2">
        <h2 id="share-ticket-title" className="heading-6">
          Give this ticket to a friend
        </h2>
        <p className="body-6 text-ink-secondary">
          {isShared && ticket.share
            ? `The first person to claim it with your link gets the ticket. The link works until ${formatDateTime(ticket.share.expiresAt)}. Until someone claims it, the ticket stays yours.`
            : "You get a link that works once. When your friend claims the ticket, it moves to their account with a new QR code, and yours stops working."}
        </p>
      </div>

      {error && <FormMessage tone="error">{errorMessage(error)}</FormMessage>}
      {isShared && share.data && <NewLink key={share.data.url} link={share.data} />}

      <div className="flex flex-col gap-2">
        {!isShared && (
          <Button variant="secondary" disabled={isBusy} onClick={createLink}>
            {share.isPending ? "Creating the link" : "Create a link"}
          </Button>
        )}
        {isShared && !share.data && (
          <ConfirmButton
            label="Replace it with a new link"
            question="Make a new link? The one you already sent stops working."
            confirmLabel="Yes, make a new link"
            cancelLabel="Keep the old one"
            busyLabel="Creating the link"
            isBusy={share.isPending}
            disabled={stopSharing.isPending}
            onConfirm={createLink}
          />
        )}
        {isShared && (
          <Button variant="secondary" disabled={isBusy} onClick={turnOff}>
            {stopSharing.isPending ? "Turning off the link" : "Turn off the link"}
          </Button>
        )}
      </div>
    </section>
  );
}

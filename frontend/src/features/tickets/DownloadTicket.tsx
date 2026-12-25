import { DownloadSimpleIcon } from "@phosphor-icons/react";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { errorMessage } from "../../lib/api-errors";
import { saveFile } from "../../lib/save-file";
import { useTicketPdf } from "./tickets.hooks";
import type { Ticket } from "./tickets.types";

/** For printing, or for a phone without a connection at the entrance. */
export function DownloadTicket({ ticket }: { ticket: Ticket }) {
  const pdf = useTicketPdf(ticket.id);
  const fileName = `FairSeat ticket, row ${ticket.rowLabel}, seat ${ticket.number}.pdf`;

  return (
    <div className="flex w-full max-w-xs flex-col gap-2">
      <Button
        variant="secondary"
        disabled={pdf.isPending}
        onClick={() => pdf.mutate(undefined, { onSuccess: (file) => saveFile(file, fileName) })}
      >
        <DownloadSimpleIcon size={16} aria-hidden="true" />
        {pdf.isPending ? "Creating the PDF" : "Download as PDF"}
      </Button>
      {pdf.isError && <FormMessage tone="error">{errorMessage(pdf.error)}</FormMessage>}
    </div>
  );
}

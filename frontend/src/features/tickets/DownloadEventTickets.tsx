import { DownloadSimpleIcon } from "@phosphor-icons/react";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { errorMessage } from "../../lib/api-errors";
import { saveFile } from "../../lib/save-file";
import { useEventTicketsPdf } from "./tickets.hooks";

/** All tickets for one event in one file, with a page for each seat. */
export function DownloadEventTickets({ eventId, count }: { eventId: string; count: number }) {
  const pdf = useEventTicketsPdf(eventId);

  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        variant="secondary"
        size="sm"
        disabled={pdf.isPending}
        onClick={() =>
          pdf.mutate(undefined, { onSuccess: (file) => saveFile(file, "FairSeat tickets.pdf") })
        }
      >
        <DownloadSimpleIcon size={16} aria-hidden="true" />
        {pdf.isPending ? "Creating the PDF" : `Download all ${count} tickets`}
      </Button>
      {pdf.isError && <FormMessage tone="error">{errorMessage(pdf.error)}</FormMessage>}
    </div>
  );
}

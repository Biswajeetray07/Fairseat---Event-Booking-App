import { z } from "zod";

function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

export const ticketPdfQuerySchema = z.object({
  /** The reader's own, so the PDF shows the same time as the web app. */
  timeZone: z.string().max(60).refine(isTimeZone, "Unknown time zone").default("UTC"),
});

export type TicketPdfQuery = z.infer<typeof ticketPdfQuerySchema>;

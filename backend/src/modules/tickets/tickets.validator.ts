import { z } from "zod";

export const eventPdfQuerySchema = z.object({ eventId: z.uuid() });

export type EventPdfQuery = z.infer<typeof eventPdfQuerySchema>;

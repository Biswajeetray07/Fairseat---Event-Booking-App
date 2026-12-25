import { z } from "zod";

export const claimTicketSchema = z.object({
  /** The secret part of the link. A wrong one is answered with a 404, whatever it looks like. */
  token: z.string().min(1).max(200),
});

export type ClaimTicketInput = z.infer<typeof claimTicketSchema>;

import { z } from "zod";

export const holdSeatsSchema = z.object({
  /** At most 10, the highest ticket limit an event can have. */
  seatIds: z
    .array(z.int32().positive())
    .min(1)
    .max(10)
    .refine((ids) => new Set(ids).size === ids.length, "Each seat can only be listed once"),
});

export type HoldSeatsInput = z.infer<typeof holdSeatsSchema>;

export const listBookingsQuerySchema = z.object({
  /** Only the bookings for this event. */
  eventId: z.uuid().optional(),
});

export type ListBookingsQuery = z.infer<typeof listBookingsQuerySchema>;

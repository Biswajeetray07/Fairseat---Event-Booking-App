import { z } from "zod";

export const checkInSchema = z.object({
  /** What the QR code says, or the code to type. A wrong one is a 422, whatever it looks like. */
  code: z.string().trim().min(1).max(200),
  /** Made up by the app for every scan, so that asking again after a lost answer is safe. */
  checkInId: z.uuid(),
});

export type CheckInInput = z.infer<typeof checkInSchema>;

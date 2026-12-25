import { z } from "zod";

/** Also the rule for the name at sign up. */
export const nameSchema = z
  .string()
  .trim()
  .min(2, "Name must be at least 2 characters long")
  .max(50, "Name cannot exceed 50 characters");

export const updateProfileSchema = z.object({
  /** Null removes the name, which is optional. */
  name: nameSchema.nullable(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

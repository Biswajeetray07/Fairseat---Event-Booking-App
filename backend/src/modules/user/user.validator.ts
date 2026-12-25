import { z } from "zod";

/** Line breaks, control characters, marks that reverse the text after them, and links. */
const NOT_IN_A_NAME = /[\p{Cc}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069]|:\/\//u;

/** Also the rule for the name at sign up. */
export const nameSchema = z
  .string()
  .trim()
  .min(2, "Name must be at least 2 characters long")
  .max(50, "Name cannot exceed 50 characters")
  .refine((name) => !NOT_IN_A_NAME.test(name), "Name cannot contain links or line breaks");

export const updateProfileSchema = z.object({
  /** Null removes the name, which is optional. */
  name: nameSchema.nullable(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

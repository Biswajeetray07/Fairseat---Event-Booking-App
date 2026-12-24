import { z } from "zod";

/** The web app sends a random UUID in this header, and the same one when it tries again. */
export const idempotencyKeySchema = z.string().regex(/^[\w-]{16,100}$/);

import { z } from "zod";

// Where a page of events ended. It holds both values the list is sorted by, so the database
// can jump straight to the next page. The ID decides between events that start together.

export interface EventCursor {
  startsAt: Date;
  id: string;
}

export function createCursor({ startsAt, id }: EventCursor): string {
  return `${startsAt.toISOString()}_${id}`;
}

export const cursorSchema = z
  .string()
  .transform((value) => {
    const [startsAt, id] = value.split("_");
    return { startsAt, id };
  })
  .pipe(
    z.object({
      startsAt: z.iso.datetime().transform((value) => new Date(value)),
      id: z.uuid(),
    }),
  );

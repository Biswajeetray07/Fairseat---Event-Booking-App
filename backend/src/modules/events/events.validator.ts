import { z } from "zod";
import { isTimeZone } from "../../lib/time-zone.js";
import { cursorSchema } from "./events.cursor.js";
import { MAX_POSTER_BYTES, POSTER_TYPES } from "./events.poster.js";

export const MAX_SEATS_PER_EVENT = 5000;

/** An exact moment with a time zone, such as 2027-03-14T19:00:00+05:30. */
const momentSchema = z.iso
  .datetime({ offset: true, error: "Must be a date and time with a time zone" })
  .transform((value) => new Date(value));

function hasDuplicates(names: string[]): boolean {
  return new Set(names.map((name) => name.toLowerCase())).size !== names.length;
}

const priceTierSchema = z.object({
  name: z.string().trim().min(1).max(40),
  /** In paise, so 150000 is ₹1,500. */
  price: z.number().int().min(100).max(10_000_000),
});

const sectionSchema = z.object({
  name: z.string().trim().min(1).max(40),
  /** The name of one of the price tiers. */
  tier: z.string().trim(),
  rows: z.number().int().min(1).max(100),
  seatsPerRow: z.number().int().min(1).max(100),
});

/** The organizer describes blocks of seats, and the server creates every seat in them. */
const layoutSchema = z
  .object({
    priceTiers: z.array(priceTierSchema).min(1).max(10),
    sections: z.array(sectionSchema).min(1).max(50),
  })
  .superRefine(({ priceTiers, sections }, ctx) => {
    const tierNames = priceTiers.map((tier) => tier.name);

    if (hasDuplicates(tierNames)) {
      ctx.addIssue({
        code: "custom",
        path: ["priceTiers"],
        message: "Price tier names must differ",
      });
    }
    if (hasDuplicates(sections.map((section) => section.name))) {
      ctx.addIssue({ code: "custom", path: ["sections"], message: "Section names must differ" });
    }
    sections.forEach((section, index) => {
      if (!tierNames.includes(section.tier)) {
        ctx.addIssue({
          code: "custom",
          path: ["sections", index, "tier"],
          message: `There is no price tier called "${section.tier}"`,
        });
      }
    });

    const seatCount = sections.reduce((sum, { rows, seatsPerRow }) => sum + rows * seatsPerRow, 0);
    if (seatCount > MAX_SEATS_PER_EVENT) {
      ctx.addIssue({
        code: "custom",
        path: ["sections"],
        message: `An event can have at most ${MAX_SEATS_PER_EVENT} seats`,
      });
    }
  });

export type EventLayout = z.infer<typeof layoutSchema>;

const categorySchema = z.enum(["CONCERT", "COMEDY", "SPORTS", "FEST"]);

export const createEventSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(5000).optional(),
  category: categorySchema,
  venue: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80),
  startsAt: momentSchema,
  salesOpenAt: momentSchema,
  /** Where the event takes place, such as "Asia/Kolkata". */
  timeZone: z.string().max(60).refine(isTimeZone, "Unknown time zone").optional(),
  ticketLimit: z.number().int().min(1).max(10).optional(),
  layout: layoutSchema,
});

export type CreateEventInput = z.infer<typeof createEventSchema>;

/** Every field is optional. A new layout replaces the old one completely. */
export const updateEventSchema = createEventSchema.partial();

export type UpdateEventInput = z.infer<typeof updateEventSchema>;

export const posterUploadSchema = z.object({
  contentType: z.enum(POSTER_TYPES, "Posters must be JPEG, PNG or WebP images"),
  /** In bytes. The upload link only accepts a file of exactly this size. */
  size: z.int().positive().max(MAX_POSTER_BYTES, "A poster can be at most 5 MB"),
});

export type PosterUploadInput = z.infer<typeof posterUploadSchema>;

export const setPosterSchema = z.object({
  /** The key that came with the upload link. */
  key: z.string().min(1).max(200),
});

export type SetPosterInput = z.infer<typeof setPosterSchema>;

export const setWaitingRoomSchema = z.object({ enabled: z.boolean() });

export type SetWaitingRoomInput = z.infer<typeof setWaitingRoomSchema>;

export const pauseSalesSchema = z.object({ paused: z.boolean() });

export type PauseSalesInput = z.infer<typeof pauseSalesSchema>;

export const listEventsQuerySchema = z.object({
  /** Words to find in the title, venue or city. */
  q: z.string().trim().max(100).optional(),
  category: categorySchema.optional(),
  /** Only events that start before this moment. */
  before: momentSchema.optional(),
  /** The nextCursor of the previous page. Send the same search along with it. */
  cursor: cursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type ListEventsQuery = z.infer<typeof listEventsQuerySchema>;

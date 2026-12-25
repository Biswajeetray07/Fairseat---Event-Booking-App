/** Where the signed-in user stands on the waitlist of an event. Dates arrive as ISO strings. */
export interface WaitlistPlace {
  status: "NOT_JOINED" | "WAITING" | "LEFT";
  /** Only set while waiting. */
  peopleAhead: number | null;
  /** From then on, no tickets are taken back. */
  closesAt: string;
}

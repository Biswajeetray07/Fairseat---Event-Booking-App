import { describe, expect, it } from "vitest";
import { ticketsPdf, type TicketPdf } from "./ticket.template.js";

const TICKET: TicketPdf = {
  event: {
    title: "Mumbai Nights",
    venue: "Harbour Arena",
    city: "Mumbai",
    startsAt: new Date("2027-03-14T13:30:00Z"),
    timeZone: "Asia/Kolkata",
  },
  section: "Balcony",
  rowLabel: "C",
  number: 12,
  tier: "Standard",
  qrCode: `1b0fc3d2-6d5c-4c5e-9d5b-0a1b2c3d4e5f.1.${"a".repeat(43)}`,
  manualCode: "1B0FC3D2K7QP9DXM",
};

const ticketPdf = (ticket: TicketPdf) => ticketsPdf([ticket]);

function countPages(pdf: Buffer): number {
  return pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length ?? 0;
}

describe("a ticket as a PDF", () => {
  it("is one page", async () => {
    const pdf = await ticketPdf(TICKET);

    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(countPages(pdf)).toBe(1);
  });

  it("still fits on one page with very long names, in other scripts too", async () => {
    const pdf = await ticketPdf({
      ...TICKET,
      event: {
        ...TICKET.event,
        title: `मुंबई की रातें Концерт ${"with many guests ".repeat(6)}`.slice(0, 120),
        venue: "International Exhibition Centre ".repeat(4).slice(0, 120),
        city: "Thiruvananthapuram ".repeat(5).slice(0, 80),
      },
      section: "Upper balcony on the left of the stage",
      tier: "Premium with a view of the whole stage",
    });

    expect(countPages(pdf)).toBe(1);
  });

  it("has one page for each ticket", async () => {
    const pdf = await ticketsPdf([12, 13, 14].map((number) => ({ ...TICKET, number })));

    expect(countPages(pdf)).toBe(3);
  });

  it("does not mix up tickets that are made at the same moment", async () => {
    const other = { ...TICKET, event: { ...TICKET.event, title: "Delhi Comedy Club" } };
    const [first, second] = await Promise.all([ticketPdf(TICKET), ticketPdf(other)]);

    expect(first).toHaveLength((await ticketPdf(TICKET)).length);
    expect(second).toHaveLength((await ticketPdf(other)).length);
  });
});

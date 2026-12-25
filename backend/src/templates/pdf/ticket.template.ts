import { readFileSync } from "node:fs";
import { setImmediate as letOthersWork } from "node:timers/promises";
import * as fontkit from "fontkit";
import PDFDocument from "pdfkit";
import qrcode from "qrcode-generator";

export interface TicketPdf {
  event: { title: string; venue: string; city: string; startsAt: Date; timeZone: string };
  section: string;
  rowLabel: string;
  number: number;
  tier: string;
  qrCode: string;
  manualCode: string;
}

/**
 * The fonts that every PDF reader has cannot write names in Hindi or Russian, for example. Only
 * the characters that are used end up in the file.
 *
 * Getting a font ready takes about 0.1 seconds, and the server can do nothing else meanwhile. So
 * every PDF shares the same two. pdfkit accepts them like this, but its types do not say so.
 */
function readFont(file: string): Buffer {
  const data = readFileSync(new URL(`./fonts/${file}`, import.meta.url));
  return fontkit.create(data) as unknown as Buffer;
}

const REGULAR = readFont("NotoSans-Regular.ttf");
const SEMIBOLD = readFont("NotoSans-SemiBold.ttf");

const INK = "#0a0a0a";
const INK_SECONDARY = "#525252";
const LINE = "#d4d4d4";

// In points. An A4 page is 595 wide and 842 high.
const MARGIN = 56;
const WIDTH = 595 - 2 * MARGIN;
const COLUMN_GAP = 12;
const QR_SIZE = 210;
/** In characters. Longer titles are written smaller, so that everything fits on one page. */
const LONG_TITLE = 60;

type Doc = PDFKit.PDFDocument;

function formatDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
    timeZoneName: "short",
  }).format(date);
}

/** A line of small facts next to each other. The highest one decides where the page goes on. */
function drawFacts(doc: Doc, facts: { label: string; value: string }[]): void {
  const top = doc.y;
  const width = (WIDTH - COLUMN_GAP * (facts.length - 1)) / facts.length;
  let bottom = top;
  facts.forEach(({ label, value }, index) => {
    const x = MARGIN + index * (width + COLUMN_GAP);
    doc.font(REGULAR).fontSize(10).fillColor(INK_SECONDARY).text(label, x, top, { width });
    doc
      .font(SEMIBOLD)
      .fontSize(15)
      .fillColor(INK)
      .text(value, x, doc.y + 2, { width });
    bottom = Math.max(bottom, doc.y);
  });
  doc.x = MARGIN;
  doc.y = bottom;
}

function drawTearLine(doc: Doc): void {
  doc
    .moveTo(MARGIN, doc.y)
    .lineTo(MARGIN + WIDTH, doc.y)
    .lineWidth(1)
    .dash(4, { space: 4 })
    .stroke(LINE)
    .undash();
}

/** As shapes and not as a picture, so it stays sharp at any size. */
function drawQrCode(doc: Doc, text: string, x: number, y: number, size: number): void {
  const code = qrcode(0, "M");
  code.addData(text);
  code.make();

  const count = code.getModuleCount();
  const dot = size / count;
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) {
      if (code.isDark(row, column)) doc.rect(x + column * dot, y + row * dot, dot, dot);
    }
  }
  doc.fill(INK);
}

/** To print or to keep on a phone. One page for each ticket, all for the same event. */
export async function ticketsPdf(tickets: TicketPdf[]): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margin: MARGIN,
    lang: "en",
    autoFirstPage: false,
    info: {
      Title: `${tickets.length === 1 ? "Ticket" : "Tickets"} for ${tickets[0].event.title}`,
      Author: "FairSeat",
    },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<void>((resolve, reject) => {
    doc.on("end", resolve);
    doc.on("error", reject);
  });

  for (const ticket of tickets) {
    doc.addPage();
    drawTicket(doc, ticket);
    await letOthersWork();
  }

  doc.end();
  await finished;
  return Buffer.concat(chunks);
}

function drawTicket(doc: Doc, ticket: TicketPdf): void {
  const { event } = ticket;
  doc.font(SEMIBOLD).fontSize(12).fillColor(INK).text("FairSeat");
  doc.moveDown(1.5);
  doc.fontSize(event.title.length > LONG_TITLE ? 18 : 24).text(event.title);
  doc.moveDown(0.4);
  doc.font(REGULAR).fontSize(12).fillColor(INK_SECONDARY);
  doc.text(formatDate(event.startsAt, event.timeZone));
  doc.text(`${event.venue}, ${event.city}`);
  doc.y += 24;

  drawFacts(doc, [
    { label: "Section", value: ticket.section },
    { label: "Row", value: ticket.rowLabel },
    { label: "Seat", value: String(ticket.number) },
    { label: "Category", value: ticket.tier },
  ]);
  doc.y += 24;
  drawTearLine(doc);
  doc.y += 32;

  drawQrCode(doc, ticket.qrCode, MARGIN + (WIDTH - QR_SIZE) / 2, doc.y, QR_SIZE);
  doc.y += QR_SIZE + 24;

  const centered = { width: WIDTH, align: "center" } as const;
  doc.font(REGULAR).fontSize(11).fillColor(INK_SECONDARY);
  doc.text("Show this code at the entrance. If it cannot be scanned, read this out:", centered);
  doc.font(SEMIBOLD).fontSize(16).fillColor(INK);
  // In groups of 4, which are easier to read out
  doc.text(ticket.manualCode.replace(/.{4}(?=.)/g, "$& "), centered);
  doc.moveDown(1.5);
  doc.font(REGULAR).fontSize(9).fillColor(INK_SECONDARY);
  doc.text(
    "It lets one person in, once. If you give this ticket to someone else or return it, this page stops working. The ticket in your FairSeat account is always up to date.",
    centered,
  );
}

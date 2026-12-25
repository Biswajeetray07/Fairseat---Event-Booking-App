import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { signAccessToken } from "../src/lib/jwt.js";
import { prisma } from "../src/lib/prisma.js";
import { eventsService } from "../src/modules/events/events.service.js";

// The people in crash-payments.ts, and the events they go to.

const DAY = 24 * 60 * 60 * 1000;
const SEATS_PER_ROW = 2;
/** Longer than any crash in the test lasts. */
const PATIENCE_MS = 90_000;
const RETRY_PAUSE_MS = 300;

async function createUser(role: "BUYER" | "ORGANIZER") {
  return prisma.user.create({
    data: {
      email: `load-test-${randomUUID()}@fairseat.local`,
      passwordHash: "cannot-sign-in",
      isEmailVerified: true,
      role,
    },
    select: { id: true, email: true },
  });
}

/** An event that is on sale. Returns its seats in pairs, because every buyer takes two. */
export async function createSale(pairs: number): Promise<{ id: string; pairs: number[][] }> {
  const organizer = await createUser("ORGANIZER");
  const { id } = await eventsService.create(organizer.id, {
    title: "Lights Out",
    category: "CONCERT",
    venue: "Load Test Hall",
    city: "Nowhere",
    startsAt: new Date(Date.now() + 30 * DAY),
    salesOpenAt: new Date(Date.now() - DAY),
    layout: {
      priceTiers: [{ name: "Only", price: 100_000 }],
      sections: [{ name: "Main", tier: "Only", rows: pairs, seatsPerRow: SEATS_PER_ROW }],
    },
  });
  await eventsService.publish(id, organizer.id);

  const seats = await prisma.seat.findMany({ where: { eventId: id }, orderBy: { id: "asc" } });
  return {
    id,
    pairs: Array.from({ length: pairs }, (_, index) =>
      seats.slice(index * SEATS_PER_ROW, (index + 1) * SEATS_PER_ROW).map((seat) => seat.id),
    ),
  };
}

/** How the payment provider tells us about a payment. "never" loses the message. */
export type ProviderMessage = "once" | "repeated" | "never";

/** Asks again after an error, with the same idempotency key, as the web app does. */
export class Buyer {
  bookingId = "";
  private checkoutUrl = "";
  private readonly idempotencyKey = randomUUID();

  private constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    readonly email: string,
  ) {}

  static async create(baseUrl: string): Promise<Buyer> {
    const { id, email } = await createUser("BUYER");
    return new Buyer(baseUrl, signAccessToken({ userId: id }), email);
  }

  async hold(eventId: string, seatIds: number[]): Promise<void> {
    const { id } = await this.send<{ id: string }>("POST", `/events/${eventId}/holds`, { seatIds });
    this.bookingId = id;
  }

  /** Gets the address of the checkout page. */
  async startPayment(): Promise<void> {
    const path = `/bookings/${this.bookingId}/payment`;
    this.checkoutUrl = (await this.send<{ checkoutUrl: string }>("POST", path)).checkoutUrl;
  }

  /** What happens on the provider's page. The API has no part in it. */
  async pay(webhook: ProviderMessage): Promise<void> {
    const { status } = await fetch(`${this.checkoutUrl}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ webhook }),
      redirect: "manual",
    });
    if (status !== 303) throw new Error(`The checkout page answered ${status}`);
  }

  /** Someone who has paid may be told that it is too late to cancel. */
  async cancel(): Promise<void> {
    await this.send("DELETE", `/bookings/${this.bookingId}`, undefined, "BOOKING_CONFIRMED");
  }

  // ─── Returned tickets ──────────────────────────────────────────────────────

  async returnOneTicket(): Promise<void> {
    const [ticket] = await this.send<{ id: string }[]>("GET", "/tickets");
    await this.send("POST", `/tickets/${ticket.id}/return`);
  }

  async joinWaitlist(eventId: string): Promise<void> {
    await this.send("POST", `/events/${eventId}/waitlist`);
  }

  /** Waits until the ticket is offered to them, and gets a booking for it. */
  async acceptOffer(eventId: string): Promise<void> {
    const giveUpAt = Date.now() + PATIENCE_MS;
    while (Date.now() < giveUpAt) {
      const { offer } = await this.send<{ offer: { id: string } | null }>(
        "GET",
        `/events/${eventId}/waitlist`,
      );
      if (offer) {
        const path = `/return-offers/${offer.id}/booking`;
        this.bookingId = (await this.send<{ id: string }>("POST", path)).id;
        return;
      }
      await sleep(RETRY_PAUSE_MS);
    }
    throw new Error("The returned ticket was never offered");
  }

  // ─── Requests ──────────────────────────────────────────────────────────────

  private async send<T>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    body?: object,
    acceptedCode?: string,
  ): Promise<T> {
    const giveUpAt = Date.now() + PATIENCE_MS;
    let problem = "";
    while (Date.now() < giveUpAt) {
      const answer = await this.sendOnce<T>(method, path, body);
      if (answer.ok || (answer.code && answer.code === acceptedCode)) return answer.data as T;

      problem = answer.code ?? "no answer";
      const isTemporary = answer.status === 0 || problem === "REQUEST_IN_PROGRESS";
      if (!isTemporary) throw new Error(`${method} ${path}: ${answer.status} ${problem}`);
      await sleep(RETRY_PAUSE_MS);
    }
    throw new Error(`${method} ${path}: gave up, ${problem}`);
  }

  /** Status 0 means that the server died before it answered, or that it is not running. */
  private async sendOnce<T>(
    method: string,
    path: string,
    body?: object,
  ): Promise<{ ok: boolean; status: number; data?: T; code?: string }> {
    try {
      const response = await fetch(`${this.baseUrl}/api${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": "application/json",
          "Idempotency-Key": this.idempotencyKey,
        },
        body: body && JSON.stringify(body),
      });
      const answer = (await response.json()) as { data?: T; error?: { code?: string } };
      return {
        ok: response.ok,
        status: response.status,
        data: answer.data,
        code: answer.error?.code,
      };
    } catch {
      return { ok: false, status: 0 };
    }
  }
}

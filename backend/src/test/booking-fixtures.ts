import { randomUUID } from "node:crypto";
import request from "supertest";
import app from "../app.js";
import type { Role } from "../generated/prisma/client.js";
import { signAccessToken } from "../lib/jwt.js";
import { prisma } from "../lib/prisma.js";
import { eventsService } from "../modules/events/events.service.js";
import { paymentsService } from "../modules/payments/payments.service.js";

// Accounts, events and bookings for tests that need them but are about something else.
// Every test file uses its own email prefix, so it only deletes its own data.

const DAY = 24 * 60 * 60 * 1000;

export const SEAT_PRICE = 150_000;

export async function createAccount(emailPrefix: string, role: Role) {
  const { id } = await prisma.user.create({
    data: {
      email: `${emailPrefix}${randomUUID()}@test.local`,
      passwordHash: "not-used",
      isEmailVerified: true,
      role,
    },
  });
  return { id, authorization: `Bearer ${signAccessToken({ userId: id })}` };
}

/** Publishes an event with 4 seats that is already on sale. */
export async function createEventOnSale(organizerId: string, startsInDays = 30) {
  const { id } = await eventsService.create(organizerId, {
    title: "Mumbai Nights",
    category: "CONCERT",
    venue: "Harbour Arena",
    city: "Mumbai",
    startsAt: new Date(Date.now() + startsInDays * DAY),
    salesOpenAt: new Date(Date.now() - DAY),
    layout: {
      priceTiers: [{ name: "Standard", price: SEAT_PRICE }],
      sections: [{ name: "Main", tier: "Standard", rows: 1, seatsPerRow: 4 }],
    },
  });
  await eventsService.publish(id, organizerId);

  const seats = await prisma.seat.findMany({ where: { eventId: id }, orderBy: { id: "asc" } });
  return { id, seatIds: seats.map((seat) => seat.id) };
}

export async function holdSeats(
  authorization: string,
  eventId: string,
  seatIds: number[],
): Promise<string> {
  const res = await request(app)
    .post(`/api/events/${eventId}/holds`)
    .set("Authorization", authorization)
    .send({ seatIds });
  if (res.status !== 201) throw new Error(`Could not hold seats: ${JSON.stringify(res.body)}`);
  return res.body.data.id;
}

/** Skips the checkout page, and goes straight to what happens after the buyer has paid. */
export async function payForBooking(bookingId: string): Promise<void> {
  const booking = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  const payment = await prisma.payment.create({
    data: { bookingId, amount: booking.total, currency: "INR", nextCheckAt: new Date() },
  });
  await paymentsService.handlePaid({
    paymentId: payment.id,
    providerPaymentId: `pay_${randomUUID()}`,
    amount: payment.amount,
    currency: payment.currency,
  });
}

export async function deleteAccounts(emailPrefix: string): Promise<void> {
  const email = { startsWith: emailPrefix };
  // Also deletes their seats, bookings, payments and tickets
  await prisma.event.deleteMany({ where: { organizer: { email } } });
  await prisma.user.deleteMany({ where: { email } });
}

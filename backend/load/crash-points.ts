import { bookingsRepository } from "../src/modules/bookings/bookings.repository.js";
import { emailsRepository } from "../src/modules/emails/emails.repository.js";
import { idempotencyRepository } from "../src/modules/payments/idempotency.repository.js";
import { paymentsRepository } from "../src/modules/payments/payments.repository.js";
import { paymentsService } from "../src/modules/payments/payments.service.js";
import { ticketsRepository } from "../src/modules/tickets/tickets.repository.js";
import { waitingRoomRepository } from "../src/modules/waiting-room/waiting-room.repository.js";
import { emailService } from "../src/service/email/email.service.js";
import { paymentProvider } from "../src/service/payment/payment.service.js";

// The places where crash-server.ts can stop. The code of the API knows nothing about them.

/** Everything that a payment goes through. */
const parts = {
  bookingsRepository,
  emailService,
  emailsRepository,
  idempotencyRepository,
  paymentProvider,
  paymentsRepository,
  paymentsService,
  ticketsRepository,
  waitingRoomRepository,
};

type Parts = typeof parts;
type AsyncMethod<Part> = {
  [Name in keyof Part]: Part[Name] extends (...args: never[]) => Promise<unknown> ? Name : never;
}[keyof Part] &
  string;

/**
 * Such as "after paymentsRepository.markSucceeded". TypeScript knows every name, so renaming a
 * method cannot quietly switch off a crash test.
 */
export type CrashPoint = {
  [Name in keyof Parts]: `${"before" | "after"} ${Name}.${AsyncMethod<Parts[Name]>}`;
}[keyof Parts];

/** From now on, whoever gets to this point calls onReached and never gets any further. */
export function stopAt(point: CrashPoint, onReached: () => void): void {
  const [when, path] = point.split(" ");
  const [partName, method] = path.split(".");
  const part = parts[partName as keyof Parts] as unknown as Record<
    string,
    (...args: unknown[]) => Promise<unknown>
  >;
  const original = part[method];

  part[method] = async (...args) => {
    if (when === "after") await original.apply(part, args);
    onReached();
    return new Promise<never>(() => undefined);
  };
}

import type { PaymentStatus } from "../../generated/prisma/client.js";
import type { PaymentRecord } from "./payments.repository.js";

/** The amount is in the smallest unit of the currency (paise for INR). */
export interface PaymentDTO {
  id: string;
  status: PaymentStatus;
  amount: number;
  currency: string;
  /** Send the buyer here to pay. */
  checkoutUrl: string | null;
}

export function toPaymentDTO(payment: PaymentRecord): PaymentDTO {
  const { id, status, amount, currency, checkoutUrl } = payment;
  return { id, status, amount, currency, checkoutUrl };
}

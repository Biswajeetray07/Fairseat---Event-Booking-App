// Remembers that the buyer went to the payment page for a booking. When they come back, the
// booking page then knows that a payment may be on its way, and waits for it.

const key = (bookingId: string) => `fairseat.checkout-opened.${bookingId}`;

export function rememberCheckoutVisit(bookingId: string): void {
  sessionStorage.setItem(key(bookingId), "yes");
}

export function hasVisitedCheckout(bookingId: string): boolean {
  return sessionStorage.getItem(key(bookingId)) !== null;
}

/** The amount is in the smallest unit of the currency, so 150000 is ₹1,500.00. */
export function formatMoney(amount: number, currency: string): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(amount / 100);
}

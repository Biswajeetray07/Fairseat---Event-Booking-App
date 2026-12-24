const LOCALE = "en-IN";

const dateFormat = new Intl.DateTimeFormat(LOCALE, {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat(LOCALE, { hour: "numeric", minute: "2-digit" });
const monthFormat = new Intl.DateTimeFormat(LOCALE, { month: "short" });

/** The API sends money in the smallest unit of the currency, so 150000 is ₹1,500. */
export function formatMoney(amount: number, currency: string): string {
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency,
    minimumFractionDigits: amount % 100 === 0 ? 0 : 2,
  }).format(amount / 100);
}

/** For example "Sun, 14 Mar 2027, 7:00 pm", in the visitor's own time zone. */
export function formatDateTime(isoDate: string): string {
  const date = new Date(isoDate);
  return `${dateFormat.format(date)}, ${timeFormat.format(date)}`;
}

const listFormat = new Intl.ListFormat("en", { type: "conjunction" });

/** For example "C7, C8 and D1" becomes one readable phrase. */
export function formatList(items: string[]): string {
  return listFormat.format(items);
}

const numberFormat = new Intl.NumberFormat(LOCALE);

/** With separators between the thousands, for example "5,000". */
export function formatNumber(value: number): string {
  return numberFormat.format(value);
}

/** For example "1 seat" or "3 seats". */
export function formatCount(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

/** Time left as minutes and seconds, for example "9:05". */
export function formatCountdown(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The two parts of a calendar tile, for example "Mar" and "14". */
export function formatDayAndMonth(isoDate: string): { day: number; month: string } {
  const date = new Date(isoDate);
  return { day: date.getDate(), month: monthFormat.format(date) };
}

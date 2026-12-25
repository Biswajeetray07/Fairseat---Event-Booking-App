import { isKnownTimeZone, offsetAt, OWN_TIME_ZONE } from "./time-zone";

const LOCALE = "en-IN";

interface DateFormats {
  date: Intl.DateTimeFormat;
  time: Intl.DateTimeFormat;
  day: Intl.DateTimeFormat;
  month: Intl.DateTimeFormat;
  zoneName: Intl.DateTimeFormat;
}

const formatsByZone = new Map<string, DateFormats>();

/** Creating these is slow, so each zone gets one set that is used again. */
function formatsFor(timeZone: string): DateFormats {
  let formats = formatsByZone.get(timeZone);
  if (!formats) {
    const create = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(LOCALE, { timeZone, ...options });
    formats = {
      date: create({ weekday: "short", day: "numeric", month: "short", year: "numeric" }),
      time: create({ hour: "numeric", minute: "2-digit" }),
      day: create({ day: "numeric" }),
      month: create({ month: "short" }),
      zoneName: create({ timeZoneName: "short" }),
    };
    formatsByZone.set(timeZone, formats);
  }
  return formats;
}

/** The API sends money in the smallest unit of the currency, so 150000 is ₹1,500. */
export function formatMoney(amount: number, currency: string): string {
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency,
    minimumFractionDigits: amount % 100 === 0 ? 0 : 2,
  }).format(amount / 100);
}

/**
 * For example "Sun, 14 Mar, 2027, 7:00 pm". For an event, give the time zone of its venue. If the
 * clocks there show another time than the visitor's, the name of the zone follows: "7:00 pm (IST)".
 */
export function formatDateTime(isoDate: string, timeZone = OWN_TIME_ZONE): string {
  const date = new Date(isoDate);
  const zone = isKnownTimeZone(timeZone) ? timeZone : OWN_TIME_ZONE;
  const formats = formatsFor(zone);
  const text = `${formats.date.format(date)}, ${formats.time.format(date)}`;

  const moment = date.getTime();
  const isSameTimeHere = offsetAt(moment, zone) === offsetAt(moment, OWN_TIME_ZONE);
  // Visitors from elsewhere have to know that this is not their own time
  if (isSameTimeHere && zone === timeZone) return text;
  const parts = formats.zoneName.formatToParts(date);
  return `${text} (${parts.find(({ type }) => type === "timeZoneName")?.value ?? zone})`;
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
export function formatDayAndMonth(
  isoDate: string,
  timeZone: string,
): { day: string; month: string } {
  const date = new Date(isoDate);
  const { day, month } = formatsFor(isKnownTimeZone(timeZone) ? timeZone : OWN_TIME_ZONE);
  return { day: day.format(date), month: month.format(date) };
}

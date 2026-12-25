// The times of an event are shown and typed in as the clock at the venue shows them. A ticket for
// a concert in Mumbai says 7 pm, no matter where its buyer is right now.

/** Some browsers still use the old names of these zones. */
const NEW_NAMES: Record<string, string | undefined> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Europe/Kiev": "Europe/Kyiv",
};

function withNewName(timeZone: string): string {
  return NEW_NAMES[timeZone] ?? timeZone;
}

/** False for a zone that this browser is too old to know. */
export function isKnownTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone });
    return true;
  } catch {
    return false;
  }
}

function findOwnTimeZone(): string {
  const { timeZone } = new Intl.DateTimeFormat().resolvedOptions();
  return isKnownTimeZone(timeZone) ? withNewName(timeZone) : "UTC";
}

/** Where this device is, for example "Asia/Kolkata". */
export const OWN_TIME_ZONE = findOwnTimeZone();

/** Every zone to choose from. The selected one is always there, even if this browser lacks it. */
export function timeZoneNames(selected: string): string[] {
  const names = Intl.supportedValuesOf("timeZone").map(withNewName);
  return [...new Set([...names, "UTC", selected])].sort();
}

const clocks = new Map<string, Intl.DateTimeFormat>();

/** Creating one of these is slow, so each zone gets one that is used again. */
function clockIn(timeZone: string): Intl.DateTimeFormat {
  let clock = clocks.get(timeZone);
  if (!clock) {
    clock = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    clocks.set(timeZone, clock);
  }
  return clock;
}

/** How many milliseconds the clocks of a zone are ahead of UTC at that moment. */
export function offsetAt(moment: number, timeZone: string): number {
  const parts: Record<string, number> = {};
  for (const { type, value } of clockIn(timeZone).formatToParts(moment)) {
    parts[type] = Number(value);
  }
  const { year, month, day, hour, minute, second } = parts;
  const shown = Date.UTC(year, month - 1, day, hour, minute, second);
  return shown - Math.floor(moment / 1000) * 1000;
}

/** "2027-03-14T13:30:00.000Z" becomes "2027-03-14T19:00" in India, for a "datetime-local" input. */
export function toLocalInput(isoDate: string, timeZone: string): string {
  const moment = Date.parse(isoDate);
  return new Date(moment + offsetAt(moment, timeZone)).toISOString().slice(0, 16);
}

/** The other way around, in milliseconds. NaN if the text is not a date and time. */
export function fromLocalInput(text: string, timeZone: string): number {
  const asUtc = Date.parse(`${text}Z`);
  if (Number.isNaN(asUtc)) return NaN;
  // Many clocks change twice a year. The first try can be on the wrong side of such a change, but
  // it is close enough to find the offset that is right.
  const firstTry = asUtc - offsetAt(asUtc, timeZone);
  return asUtc - offsetAt(firstTry, timeZone);
}

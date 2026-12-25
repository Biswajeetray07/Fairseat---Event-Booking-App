/**
 * Whether this is a name such as "Asia/Kolkata". An offset such as "+05:30" is refused, because it
 * is wrong for half of the year in many places, and older browsers cannot read it.
 */
export function isTimeZone(name: string): boolean {
  if (!/^[A-Za-z]/.test(name)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

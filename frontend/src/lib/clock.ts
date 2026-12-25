// The clock of a device can be minutes off, and then every countdown would be wrong too. Each
// answer of the API says what time it is on the server, so we can correct for that.

/** Add this to the device's clock to get the server's time. Null until the first answer. */
let offsetMs: number | null = null;

/** The current time on the server, in milliseconds. */
export function serverNow(): number {
  return Date.now() + (offsetMs ?? 0);
}

/**
 * Learns from one answer. The server read its clock at some moment between sending the request and
 * getting the answer, so the real difference lies between these two limits. A slow answer has
 * limits that are far apart, and then it does not spoil what we already know.
 */
export function learnServerTime(serverTime: number, sentAt: number, receivedAt: number): void {
  const lowest = serverTime - receivedAt;
  const highest = serverTime - sentAt;
  // The lowest one is the safe start: a sale button opens a moment late instead of too early
  offsetMs = Math.min(Math.max(offsetMs ?? lowest, lowest), highest);
}

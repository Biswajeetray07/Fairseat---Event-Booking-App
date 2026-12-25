import { useEffect, useState } from "react";
import { serverNow } from "../lib/clock";

/**
 * The current time in milliseconds, updated every second. For countdowns. It is the server's
 * time, unless you give it another clock to read.
 */
export function useNow(readClock: () => number = serverNow): number {
  const [now, setNow] = useState(readClock);

  useEffect(() => {
    const timer = setInterval(() => setNow(readClock()), 1000);
    return () => clearInterval(timer);
  }, [readClock]);

  return now;
}

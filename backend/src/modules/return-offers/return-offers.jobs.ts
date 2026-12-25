import { repeat } from "../../lib/repeat.js";
import { returnOffersService } from "./return-offers.service.js";

const INTERVAL_MS = 5_000;

/** Hands out returned tickets now and then every 5 seconds. Returns a function that stops it. */
export function startReturnOffers(): () => Promise<void> {
  return repeat("return offers", INTERVAL_MS, () => returnOffersService.handOut());
}

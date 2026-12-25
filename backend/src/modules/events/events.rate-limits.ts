import { clientIp, rateLimit, signedInUser } from "../../middleware/rate-limit.middleware.js";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/** Only counts searches for words. They can keep a database connection busy for a second. */
export const searchLimit = rateLimit({
  name: "search:ip",
  windowMs: MINUTE_MS,
  max: 120,
  key: (req) => (req.query.q ? clientIp(req) : null),
});

/** Creating or changing an event can write up to 5,000 seats. */
export const saveEventLimit = rateLimit({
  name: "save-event:user",
  windowMs: HOUR_MS,
  max: 60,
  key: signedInUser,
});

/** Every upload can be a new file in storage. */
export const posterUploadLimit = rateLimit({
  name: "poster-upload:user",
  windowMs: HOUR_MS,
  max: 30,
  key: signedInUser,
});

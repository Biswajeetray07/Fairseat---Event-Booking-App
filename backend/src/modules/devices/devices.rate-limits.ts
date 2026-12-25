import { rateLimit, signedInUser } from "../../middleware/rate-limit.middleware.js";

/** Every sign out makes the other devices renew their access token, so it is not free. */
export const signOutDeviceLimit = rateLimit({
  name: "sign-out-device:user",
  windowMs: 15 * 60 * 1000,
  max: 60,
  key: signedInUser,
});

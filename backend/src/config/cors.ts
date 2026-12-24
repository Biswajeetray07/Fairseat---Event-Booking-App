import type { CorsOptions } from "cors";
import { env } from "./env.js";

/** Only the web app may call the API from a browser, and it may send the refresh cookie. */
export const corsOptions: CorsOptions = {
  origin: env.CORS_ORIGIN,
  credentials: true,
};

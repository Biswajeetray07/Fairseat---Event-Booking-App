import type { CorsOptions } from "cors";
import { env } from "./env.js";

export const SERVER_TIME_HEADER = "X-Server-Time";

/** Only the web app may call the API from a browser, and it may send the refresh cookie. */
export const corsOptions: CorsOptions = {
  origin: env.CORS_ORIGIN,
  credentials: true,
  // Otherwise the browser hides this header from the web app
  exposedHeaders: [SERVER_TIME_HEADER],
};

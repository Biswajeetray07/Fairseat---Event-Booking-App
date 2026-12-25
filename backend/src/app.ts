import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { corsOptions } from "./config/cors.js";
import { env } from "./config/env.js";
import { errorMiddleware } from "./middleware/error.middleware.js";
import { notFound } from "./middleware/not-found.js";
import { requestLogger } from "./middleware/request-logger.js";
import { requestMetrics } from "./middleware/request-metrics.js";
import { serverTime } from "./middleware/server-time.js";
import { serveWebApp } from "./middleware/web-app.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { bookingsRouter, holdsRouter } from "./modules/bookings/bookings.routes.js";
import { checkInRouter } from "./modules/check-in/check-in.routes.js";
import { devicesRouter } from "./modules/devices/devices.routes.js";
import { demoRouter } from "./modules/demo/demo.routes.js";
import { eventsRouter, organizerEventsRouter } from "./modules/events/events.routes.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { metricsRouter } from "./modules/metrics/metrics.routes.js";
import { paymentsRouter, webhooksRouter } from "./modules/payments/payments.routes.js";
import { returnOffersRouter } from "./modules/return-offers/return-offers.routes.js";
import { seatsRouter } from "./modules/seats/seats.routes.js";
import { ticketReturnsRouter } from "./modules/ticket-returns/ticket-returns.routes.js";
import {
  ticketClaimsRouter,
  ticketSharingRouter,
} from "./modules/ticket-sharing/ticket-sharing.routes.js";
import { ticketsRouter } from "./modules/tickets/tickets.routes.js";
import { userRouter } from "./modules/user/user.routes.js";
import { waitingRoomRouter } from "./modules/waiting-room/waiting-room.routes.js";
import { waitlistRouter } from "./modules/waitlist/waitlist.routes.js";

const app = express();

app.disable("x-powered-by");
// Without a proxy, trusting its headers would let clients fake their address
if (env.TRUST_PROXY !== undefined) app.set("trust proxy", env.TRUST_PROXY);

// ─── Runs on every request ───
app.use(requestLogger);
app.use(requestMetrics);
app.use(cors(corsOptions));
app.use(serverTime);
// Before the JSON parser, because a webhook's signature needs the untouched body
app.use("/api/webhooks", webhooksRouter);
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

// ─── Modules ───
app.use("/healthz", healthRouter);
// Shows how the server is doing inside, which is nobody else's business once it is online
if (env.NODE_ENV !== "production") app.use("/metrics", metricsRouter);
app.use("/api/auth", authRouter);
app.use("/api/auth/devices", devicesRouter);
app.use("/api/users", userRouter);
app.use("/api/events", eventsRouter, seatsRouter, holdsRouter, waitingRoomRouter, waitlistRouter);
app.use("/api/organizer/events", checkInRouter, organizerEventsRouter);
app.use("/api/bookings", bookingsRouter, paymentsRouter);
app.use("/api/tickets", ticketsRouter, ticketSharingRouter, ticketReturnsRouter);
app.use("/api/ticket-claims", ticketClaimsRouter);
app.use("/api/return-offers", returnOffersRouter);
if (env.DEMO_ENABLED) app.use("/api/demo", demoRouter);

// ─── The web app, if it runs at the same address ───
if (env.SERVE_WEB_APP) app.use(serveWebApp());

// ─── Must stay last ───
app.use(notFound);
app.use(errorMiddleware);

export default app;

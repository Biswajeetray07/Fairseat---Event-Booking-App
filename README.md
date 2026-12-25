# FairSeat

[![Checks](https://github.com/Biswajeetray07/Fairseat---Event-Booking-App/actions/workflows/checks.yml/badge.svg)](https://github.com/Biswajeetray07/Fairseat---Event-Booking-App/actions/workflows/checks.yml)

A web app for buying numbered seats at high-demand live events. Everyone gets a fair chance, a seat is never sold twice, and nobody pays without getting either a ticket or a refund.

**Status:** the main journey works from start to finish on a local computer: sign up, pick seats on a live map, pay in Stripe's sandbox, and get tickets or a refund. Organizers can create events and follow their sales. It is not online yet, and no real money ever moves.

The [project brief](PROJECT_BRIEF.md) explains what we are building and why.

## Folders

```
backend/              Express API (see backend/README.md)
frontend/             React app
nginx/                Shares requests between three API servers
pgbouncer/            Settings for sharing database connections
docker-compose.yml    Everything that runs in Docker on a local computer
```

To run the API, follow the [backend README](backend/README.md).

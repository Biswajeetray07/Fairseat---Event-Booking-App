# FairSeat

[![Checks](https://github.com/Biswajeetray07/Fairseat---Event-Booking-App/actions/workflows/checks.yml/badge.svg)](https://github.com/Biswajeetray07/Fairseat---Event-Booking-App/actions/workflows/checks.yml)

A web app for buying numbered seats at high-demand live events. Everyone gets a fair chance, a seat is never sold twice, and nobody pays without getting either a ticket or a refund.

**Try it: [fairseat-f0zo.onrender.com](https://fairseat-f0zo.onrender.com).** The quickest look is the [rush demo](https://fairseat-f0zo.onrender.com/demo), which needs no account. The free server sleeps when nobody visits, so the first page can take about a minute.

This is a portfolio project. Payments run in Stripe's sandbox, so no real money ever moves. To buy a ticket, use the test card `4242 4242 4242 4242` with any future date and any CVC, and never a real card.

## What it does

**For buyers**

- Pick exact seats on a live map. They are held for 10 minutes while you pay.
- Wait in line for popular events. When sales open, everyone who is there gets a random place, so a fast connection gains nothing.
- Get a signed QR ticket for each seat, also as a PDF.
- Give a ticket to a friend with a link. They get a new code, and the old one stops working.
- Return a ticket you cannot use. It is offered to the waitlist at the original price, and you get your money back once someone has bought it.

**For organizers**

- Create an event with sections, rows, prices and a poster, and follow its sales.
- Scan tickets at the door with a phone. One scan can let in a whole group, and a mistake can be undone.

**For visitors without an account:** the page `/demo` lets a crowd of simulated buyers and bots rush for 100 seats, and shows live who gets in and whether any seat is sold twice.

## Measured results

I started with the simplest version, load tested it until something broke, and then added what fixed it. Everything ran on one laptop (AMD Ryzen 5 5500U), with the load generator, the API and the database sharing its processor.

| Question | Result |
|---|---|
| [1,000 buyers want one seat](backend/README.md#1000-buyers-1-seat) | 1 got it, 999 were told it was taken, and no request failed, in 3 of 3 runs. The [first version](backend/README.md#naive-booking-compared-with-row-locks) sold one seat to all 100 buyers. |
| [One of three servers is killed during the rush](backend/README.md#one-server-three-servers-and-a-crash) | 333 buyers got an error and asked again. Then everyone had a correct answer, with no double booking. |
| [The server that runs the waiting room is killed](backend/README.md#a-sale-with-a-waiting-room-and-two-attacks-on-its-leader) | Another one took over after 5 seconds, and none of 1,000 people lost their place. |
| [The API is killed at every step of a payment](backend/README.md#crashes-at-every-step-of-a-payment) | After 38 crashes, every payment had ended in tickets or a full refund. |
| [Searching 1 million events for a rare word](backend/README.md#searching-1-million-events) | From 4,033 ms to 11 ms, with a trigram index |
| [1,000 people open the same seat map](backend/README.md#1000-people-opening-the-same-seat-map) | 95% saw it within 1.4 s instead of 12.1 s, with 3 reads of the seats instead of 1,000 |
| [50 visitors browse without a pause](backend/README.md#many-people-browsing-at-once) | From 544 to 1,383 requests per second with Redis. Killing Redis failed no request. |

**On the live site,** the [rush demo](https://fairseat-f0zo.onrender.com/demo) with 1,000 buyers and 20 bots sold out 100 seats in 34 seconds on one free server. 95% of the holds were answered within 988 ms, and no seat was sold twice. This was a single run, and the crowd is simulated inside the server, so it is a demonstration and not a load test.

The [backend README](backend/README.md#load-tests) says how each test works, what broke on the way, and what it does not show. More than 500 automated tests run against a real PostgreSQL and Redis on every push.

## How it is built

```mermaid
flowchart LR
    B[React app] -->|requests and live updates| N[Nginx]
    B -->|uploads posters| S[(File storage)]
    N --> A[3 API servers]
    A --> P[PgBouncer] --> D[(PostgreSQL)]
    A --> R[(Redis)]
    A <-->|checkout, signed webhooks| T[Stripe sandbox]
    W[Worker] --> P
    W -->|refunds| T
    W --> M[Emails]
```

**PostgreSQL decides who gets a seat.** Redis, the cache and the live map are only for speed and display. If Redis is down, booking still works.

| Problem | Solution |
|---|---|
| Two people want the same seat | [Row locks taken in a fixed order](backend/README.md#how-a-double-booking-is-prevented), and a unique index as the last line of defence |
| Payments that are late, repeated or missing | [Idempotency keys, signed webhooks, and jobs](backend/README.md#how-every-payment-ends-in-tickets-or-a-refund) that ask the provider and retry refunds |
| A rush of buyers and bots | A [waiting room](backend/README.md#how-people-are-let-in) with a random order, one leader at a time and fencing tokens |
| Seats that change while you look at them | [Server-sent events](backend/README.md#live-seat-map), passed between servers with Redis pub/sub |
| Emails that must not get lost in a crash | An [outbox](backend/README.md#background-jobs) in the same transaction as the sale |

**Stack:** React, TypeScript, Vite, Tailwind CSS and TanStack Query. Node.js, Express, Zod, Prisma, PostgreSQL and Redis. Nginx, PgBouncer and Docker. Vitest and k6.

## Run it on your computer

You need Node.js 24 or later, Docker, and a PostgreSQL database, such as a free one from [Neon](https://neon.tech).

```sh
cd backend
npm install
cp .env.example .env     # then set DATABASE_URL and the five "change-me" secrets
npm run services:up      # test inbox, file storage and Redis, in Docker
npm run storage:setup
npm run db:migrate
npm run db:seed          # demo accounts and events. Prints how to sign in.
npm run dev
```

In a second terminal:

```sh
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. For the live demo, go to http://localhost:5173/demo. To pay for seats, also run `npm run pay` in `backend/`, which starts a fake payment provider. The [backend README](backend/README.md#payment-providers) explains how to use Stripe's sandbox.

## Known limits

- The load tests ran on one laptop with at most 1,000 people at a time. Nothing larger was measured.
- The waiting room gives each account one place. It cannot stop a person with many accounts.
- Checking in tickets needs a connection, and everyone at the doors uses the organizer's account.
- An organizer cannot cancel an event and refund everyone. They can only pause its sales.

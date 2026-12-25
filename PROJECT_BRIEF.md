# FairSeat: project brief

This is the starting point for anyone, human or AI, joining the project. It says what we are building, why, which decisions are settled, and what "done" means at each stage.

- **Status on 2026-12-25:** stage 1 is built and measured, with a web app on top. The results are in the [backend README](backend/README.md#load-tests). Stage 2 is done, without the CDN (see the next step): search is [measured with 1 million events](backend/README.md#searching-1-million-events), and the Redis cache is [measured with many visitors at once](backend/README.md#many-people-browsing-at-once). Stage 3 is done: booking keeps working when [one of three servers is killed during a rush](backend/README.md#one-server-three-servers-and-a-crash). Stage 4 is done: the waiting room keeps its order when [its leader is killed and the next one is frozen](backend/README.md#a-sale-with-a-waiting-room-and-two-attacks-on-its-leader). Stage 5 is done: every payment ended in tickets or a full refund when [the API was killed at every step of a payment](backend/README.md#crashes-at-every-step-of-a-payment).
- **Name:** "FairSeat" is a placeholder.
- **Next step:** all five stages are built. Next, the app goes online. Posters stay a local feature and the CDN is left out on purpose, because neither is part of the booking problem this project is about.

Sections 1 to 5 and section 10 are agreed. Sections 6 to 9 are a proposed technical design: follow them by default, but improve them if there is a good reason. Section 12 lists what is still open.

## 1. What we are building

FairSeat is a web app for buying numbered seats at high-demand live events: concerts first, and also comedy shows, sports matches and college fests.

**The problem.** When popular tickets go on sale, sites crash, bots grab seats, and sold-out tickets reappear at inflated prices. Ordinary buyers cannot fix this themselves.

**Our promise.** Everyone gets a fair chance, a seat is never sold twice, and nobody pays without getting either a ticket or a refund.

**Purpose.** This is a portfolio project for full-stack software engineering roles. It should look and work like a real product, and it should show real system design, with measurements to back up every claim.

### Example

1. Riya opens the page for a Mumbai concert. Sales start at 10:00.
2. She joins the waiting room early and gets a random place in line when sales open.
3. When her turn comes, she picks seats B12 and B13 on a live seat map.
4. The seats are held for her for 10 minutes while she pays. She then gets QR tickets.
5. She sends one ticket to a friend by link. The friend gets a new QR code and the old one stops working.
6. If she cannot go, she returns her ticket. It is offered to the waitlist at the original price.

## 2. Features

**Buyers**

- Sign up and log in
- An account page: name, password, signed-in devices, and becoming an organizer
- Search and browse events
- Live seat map, where seats change to held or sold on everyone's screen
- 10-minute seat holds that release automatically
- Checkout in the payment provider's test mode, with no real money
- Waiting room for high-demand sales
- QR tickets, viewable online and as a PDF
- Ticket returns and a waitlist, always at the original price
- Ticket sharing by claim link
- A limit on repeated holds, so nobody can block seats without paying

**Organizers (keep this side basic)**

- Create an event with a poster, sections, rows, seats, prices and the time zone of the venue
- Delete a draft, and pause ticket sales
- Turn the waiting room on or off
- See seats sold and revenue
- Check in tickets at the door by scanning the QR code. An old or already used code is refused. One scan can let in a group whose tickets are in one account, and a scan can be undone.

**Public demo**

- A "Start the rush" button: about 1,000 simulated buyers and some bots compete for 100 seats while visitors watch the seat map and live counters (bookings, rejections, response time, double bookings).
- It needs no account, uses its own demo event and fake payments, and has a cooldown so visitors cannot overload the server.
- `DEMO_BUYERS` sets how many buyers are simulated: 300 by default, up to 2,000 on a laptop, and 150 on the free server. The big measured tests stay in the load tests.

## 3. Not building

- Movies, buses, trains or flights
- Standing or general admission tickets (possible later: these need a counter, not seat locks)
- Split group payments. We rejected this because one person can buy all the seats and share them.
- Recommendations, reviews, chat or a mobile app
- Microservices, consistent hashing or full event sourcing
- Real payments
- Event cancellation with bulk refunds (possible later, and a good use of the job queue)

New ideas wait until stage 5 is finished. Ticket check-in, hold limits, basic metrics and CI were added on 2026-12-24 as agreed exceptions, because they support the core promises.

## 4. How we work

**Start simple, load test until something breaks, then add the concept that fixes it.** Do not add infrastructure before there is a measured reason for it. At each stage, record what broke, what was added and how the numbers changed. That record becomes the main part of the README.

- Build the backend first, then the frontend. `backend/` and `frontend/` are separate projects.
- The backend is modular: one folder per feature. [backend/README.md](backend/README.md) has the rules.
- Never publish a number that was not measured. Always say that the tests ran locally, and on what hardware.
- Keep the deliberately broken first version of booking (for example on a git tag), so the double-booking bug can be demonstrated.
- Everything must run free on one laptop with Docker Compose. Hosting is decided after stage 4.
- Judge a feature by whether it solves something users cannot easily do themselves, not by how hard it is to build.

## 5. Build stages

### Stage 1: core booking (one server and Postgres)

Build login, event creation, the seat map, holds, hold limits, payments, late-payment refunds and tickets. Set up CI, a metrics endpoint and the invariant check. Build the fake payment provider before the real one.

Done when these tests pass:

1. 1,000 users try to book one seat: exactly 1 booking, and everyone else gets a clear "seat taken" response.
2. The same payment request is sent 10 times: exactly 1 charge.
3. The same payment webhook arrives 5 times: exactly 1 ticket.
4. Two people pick overlapping groups of seats: no deadlock and no half-completed booking.
5. A hold expires: the next person can book the seat.
6. A payment arrives after someone else has taken the seats: it is refunded in full, exactly once, even if the server restarts in between.

Also: show the naive version selling a seat twice, then compare row locks with optimistic locking under the same load.

### Stage 2: fast reads

Add event search, indexes, Redis caching, and object storage for posters. A CDN in front of it was planned and then left out.

Done when search is fast with 1 million events, with query plans and timings from before and after.

### Stage 3: scaling

Add three API servers, an Nginx load balancer, PgBouncer connection pooling, and live updates that work across servers.

Done when one server can be stopped during a load test and booking still works, with all stage 1 tests passing.

### Stage 4: sale-day rush

Add the waiting room, rate limiting, leader election and the "Start the rush" demo.

Done when sending extra requests gives a bot account no better place in line, and only one server admits people at a time, even after that server is killed, or paused and then resumed.

**The project is ready for a resume at this point.**

### Stage 5: fairness and recovery

Add returns, the waitlist, ticket sharing, ticket check-in, ticket PDFs, background jobs and crash tests.

Done when, after forced crashes at every step of payment, each payment ends in a ticket or a refund, and each ticket has exactly one valid owner and QR code.

## 6. Rules that must always hold

1. A seat has at most one active booking. The database enforces this, not only the code.
2. A multi-seat hold gets every seat or none.
3. A successful payment ends in tickets or a full refund.
4. Repeating any request or webhook has no extra effect.
5. A ticket has one owner and one valid QR code at a time.
6. Postgres is the source of truth for seats. The cache, seat map and Redis are never trusted when booking.
7. Resale through FairSeat is always at the original price.

Write a check for these that can run after every load test and crash test.

## 7. Architecture (final shape, reached by stage 5)

```
Browser
   │
   ▼
 Nginx (HTTPS, routing, load balancing, basic limits)
   │
   ├──▶ API 1 ─┐
   ├──▶ API 2 ─┼──▶ PgBouncer ──▶ PostgreSQL (source of truth)
   └──▶ API 3 ─┤
               ├──▶ Redis (cache, rate limits, pub/sub)
               └──▶ Object storage (posters, local only)

 Worker (jobs saved in PostgreSQL) ──▶ emails, refunds, waitlist offers, cleanup
```

**Stack:** React, Vite, TypeScript, Tailwind CSS and TanStack Query on the frontend. Node.js, Express, TypeScript, Zod, Prisma and PostgreSQL on the backend. Then Redis, Nginx, PgBouncer, S3-compatible storage and Docker Compose. Vitest for tests and k6 for load tests.

### Where each system design concept is used

| Concept | Its job | Stage |
|---|---|---|
| Concurrency, locking, transactions | One buyer per seat | 1 |
| Idempotency | No double charges or duplicate tickets | 1 |
| Indexing, query complexity | Event search | 2 |
| Caching | Event pages and search results | 2 |
| Object storage | Posters, not used online | 2 |
| Load balancing, proxy, gateway | Nginx in front of three API servers | 3 |
| Connection pooling | Many servers sharing limited Postgres connections | 3 |
| SSE, compared with WebSocket and polling | Seat map and queue position, since updates flow one way | 1, 3, 4 |
| Rate limiting | Shared limits per account and IP address | 4 |
| Leader election | One server admits people from the waiting room | 4 |
| Job queue with an outbox | Emails, refunds and offers. In PostgreSQL and not in BullMQ, see the [backend README](backend/README.md#background-jobs). | 5 |
| CAP theorem | Booking refuses requests rather than risk a double sale. Browsing may show slightly old data. | 3 onwards |
| Event history and a light CQRS | Append-only ticket history, plus a separate fast view for the seat map | 5 |

## 8. Main flows

### Holding seats

In one transaction:

1. Take a lock for this user and event, so parallel requests cannot get around the ticket limit.
2. Lock the seat rows in seat ID order, then any affected bookings in booking ID order. **Every transaction that touches seats uses this order**, which prevents deadlocks.
3. Check that every seat is available or has an expired hold. If any is not, roll back and return `409`.
4. Deactivate any expired booking that still claims those seats.
5. Create a `PENDING` booking and mark the seats `HELD` for 10 minutes.

Expired holds are reclaimed by the next buyer in this same step. Check expiry with `clock_timestamp()`, not `now()`, because `now()` stays fixed while a transaction waits for a lock. A cleanup job only keeps the display tidy, so correctness never depends on it.

### Paying

1. The client sends an `Idempotency-Key`. The server stores the key, a hash of the request, a status (`IN_PROGRESS` or `COMPLETED`) and the response. The same key with a different body is rejected. A duplicate that arrives while the first is still running is told to retry shortly.
2. The server creates one payment per booking, passing its own idempotency key to the provider. Never call the provider inside a database transaction.
3. **Only a verified webhook, or the provider's answer to our own question, confirms a booking.** The browser returning from checkout proves nothing. It only makes the server ask right away.
4. In one transaction, the webhook handler records the provider's event ID, locks the seats and then the booking, marks the seats `SOLD`, confirms the booking and creates the tickets. If the event ID already exists, it returns success and does nothing.
5. If payment arrives late but the seats still belong to this booking, confirm it. If someone else has them, record a refund as due and let a retryable job send it. The refund is saved in the same transaction, and a job that polls Postgres sends it.
6. A reconciliation job checks with the provider about payments that have been pending too long, in case a webhook never arrived.

### Waiting room

The line is kept in PostgreSQL, so nobody loses their place if Redis restarts.

1. The waiting room opens an hour before the sale. Each account has one place per event. Everyone who joins before the sale gets a random position when it opens. Later arrivals go behind them in order of arrival.
2. One server, chosen by leader election, admits people as places inside become free. Each new leader gets a higher number (a fencing token), and admissions carrying an older number are rejected. This stops a paused server from waking up and acting as a second leader. Database locks alone would also be safe, so say that the leader mainly saves work.
3. At most 200 people are inside, and never more than there are free seats. A place becomes free when its owner holds seats, leaves, or runs out of time.
4. An admitted user has 2 minutes to enter and then 10 minutes to choose seats. The hold endpoint only accepts people who are inside. Whoever misses their turn can join again at the back.
5. Users see their position live through SSE.
6. While every remaining seat is only held, people are told that some may come back. They are told that the event is sold out once every seat is paid for.

The numbers 200, 2 and 10 are starting guesses. Measure them, then change them if needed.

This stops people gaining from speed or repeated requests. It does not stop someone with many accounts, so say so honestly. Email verification and rate limits only make that harder.

### Returning a ticket

1. The owner lists the ticket before a cutoff. They still own it until it sells.
2. The first person on the waitlist gets a 10-minute offer. If they do not pay, it moves to the next person and they lose their place. If they say no, or our email never reached them in time, they keep it.
3. The seller can change their mind at any time. If someone is deciding at that moment, they are the last one who is asked.
4. Once the new buyer has paid, one transaction cancels the old ticket and issues a new one. Only then is the seller refunded.
5. If nobody buys it before the cutoff, the seller keeps a valid ticket.

### Sharing a ticket

1. The owner creates a single-use claim link that expires.
2. The friend logs in and claims it. One transaction changes the owner and increases the ticket's QR version, so the old code stops working.
3. A ticket cannot be shared while it is listed for return.

### Checking in a ticket

1. The organizer scans the QR code, which holds the ticket ID, the QR version and a signature.
2. The server checks the signature, that the version is current and that the ticket belongs to this event.
3. It locks the ticket and marks it as used, so scanning the same code twice admits one person. Each scan has its own ID, so repeating a request after a lost answer is safe.
4. If the owner has more unused tickets for the event, the organizer can let in the whole group. All of them get the ID of that scan, so repeating it is safe, and undoing it undoes the whole group.
5. Check-in opens 24 hours before the event, when returns close.

### Files

- Posters upload straight from the browser using a presigned URL. The API checks permission first, and the file's type and size afterwards.
- Ticket PDFs are private. The API checks ownership, then creates the PDF and sends it. It is never stored, because a stored one would be out of date after the ticket is shared.
- Postgres stores only the file path.

## 9. Draft data model

Money is stored as whole numbers in the smallest unit (paise or cents), and times are stored in UTC.

| Table | Main fields |
|---|---|
| `users` | email, password hash, role (`BUYER`, `ORGANIZER`) |
| `events` | organizer, title, category, venue, city, starts at, sales open at, status, poster path, ticket limit, time zone, waiting room on/off, sales paused |
| `price_tiers` | event, name, price, currency |
| `seats` | event, section, row, number, tier, status (`AVAILABLE`, `HELD`, `SOLD`), current booking, hold expiry, version |
| `waiting_room_entries` | event, user, joined at, status (`WAITING`, `INVITED`, `INSIDE`, `LEFT`), place in line, expires at |
| `leases` | job, the server that leads it, token, expires at |
| `demo_runs` | one row for the latest run of the rush demo: event, started at, finished at, numbers |
| `bookings` | user, event, status (`PENDING`, `CONFIRMED`, `EXPIRED`, `CANCELLED`), total, expiry |
| `booking_seats` | booking, seat, price, active |
| `payments` | booking, provider, provider payment ID, status, amount |
| `refunds` | payment, returned ticket (empty for a whole-booking refund), amount, reason, status, attempts, next attempt at |
| `idempotency_keys` | user, key, request hash, status, response |
| `webhook_events` | provider event ID, received at |
| `tickets` | booking seat, owner, status (`VALID`, `RETURNED`), QR version, checked in at, check-in ID |
| `ticket_history` | ticket, what happened, who did it, QR version, when (append-only) |
| `ticket_transfers` | ticket, hash of the claim token, expiry, cancelled at, claimed at, claimed by |
| `waitlist_entries` | event, user, joined at, status |
| `ticket_returns` | ticket, seller, status, created at, withdrawn at, closed at |
| `return_offers` | ticket return, waitlist entry, booking (once they want to buy it), status, offer expiry, closed at |
| `outbox_emails` | kind, what it is about, status (`WAITING`, `SENT`, `SKIPPED`, `FAILED`), attempts, next attempt at |

Important constraints:

- Unique `(event, section, row, number)` on seats
- Unique `seat` on `booking_seats` where `active` is true. This is the final protection against double booking.
- Unique provider payment ID, unique webhook event ID, and unique `(user, key)` for idempotency

The QR code is a signature over the ticket ID and QR version, not a stored random token. With only a hash of a token stored, the app could never show the code again.

For a returned ticket, the new buyer's `booking_seats` row becomes active only when they have paid, in the same transaction that deactivates the seller's row.

### Known traps

- Prisma needs raw SQL for `SELECT ... FOR UPDATE` and a custom migration for the partial unique index.
- PgBouncer in transaction mode does not support session-level advisory locks. If leader election uses one, it needs a direct Postgres connection.
- Prisma's interactive transactions give up after a short default wait for a connection. Under a rush this looks like a random failure, so set the limits deliberately.
- A webhook can arrive before the server has saved the provider's payment ID. Send our own payment ID to the provider as a reference and look payments up by that.
- With several API servers, live updates need Redis pub/sub, and Nginx must not buffer SSE responses.
- When an SSE client reconnects, send it a fresh copy of the seat map.
- A job can be lost if the server crashes between saving to Postgres and adding to the queue. Save the job in an outbox table in the same transaction.
- A load generator running on the same laptop competes with the app for CPU, which affects results.

## 10. Costs

Development must cost nothing.

- Use payment test mode (Stripe's sandbox) for normal checkout, and a **fake payment provider** for load tests and the rush demo, because real providers limit test traffic. Put both behind one `PaymentProvider` interface.
- Use a local S3-compatible server such as SeaweedFS or Garage, and a local test inbox such as Mailpit.
- Run large load tests on the laptop only, never against paid or free hosting.
- Keep secrets in `.env`, which git ignores, and commit only `.env.example`.

## 11. Resume description

> **FairSeat – Fair Ticketing Platform for High-Demand Events**
> Built a ticketing platform with live seat selection, a randomized waiting room and face-value returns. Scaled it from one server to a load-balanced setup using caching, queues and connection pooling, handling [X] concurrent buyers with zero double bookings.

Replace `[X]` only with a measured number.

## 12. Still open

| Question | Suggested default |
|---|---|
| Final name | Keep FairSeat for now |
| Currency | INR |
| Tickets per person per event | 5 |
| Hold limit | 3 unpaid holds per person per event in an hour |
| Return cutoff | 24 hours before the event |
| Who can return a shared ticket | Only the original buyer, since refunds go to their card. The friend must share it back first. |
| Hosting | Render, with a Neon database of its own. See `render.yaml`. |

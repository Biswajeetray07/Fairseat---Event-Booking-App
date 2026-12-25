# FairSeat backend

An Express API written in TypeScript, with PostgreSQL through Prisma.

## Set up

You need Node.js 24 or later, a [Neon](https://neon.tech) database, and Docker for the test inbox, file storage and Redis.

```sh
npm install
cp .env.example .env     # then set DATABASE_URL and the five "change-me" secrets
npm run services:up      # test inbox, file storage and Redis, in Docker
npm run storage:setup    # once: creates the bucket for posters
npm run db:migrate
npm run db:seed          # optional: demo accounts and events
npm run dev
```

For `DATABASE_URL`, turn connection pooling off in Neon's connection window and copy the direct connection string.

Create each secret with `node -e "console.log(crypto.randomBytes(32).toString('hex'))"`.

- API: http://localhost:4000/healthz. It answers 503 only if the database cannot be reached. If all connections are in use, it says `busy` with a 200, because restarting a server in the middle of a rush would only make it worse.
- Test inbox: http://localhost:8025. Every email the app sends locally ends up here.

To run the API and the web app at one address, as they run online, build the web app with `npm run build` in `frontend/`. Then start the API with `SERVE_WEB_APP=true` and `CORS_ORIGIN=http://localhost:4000`, and open http://localhost:4000.

### Settings that are checked online

With `NODE_ENV=production`, the API refuses to start with settings that are only fine on a laptop, and says which ones: a `CORS_ORIGIN` without HTTPS, no `TRUST_PROXY`, rate limits that are off, the fake payment provider, a local mail server, or the storage key from `.env.example`. The load tests run in production mode on purpose, so they set `ALLOW_UNSAFE_SETTINGS=true`. Never set that online.

`TRUST_PROXY` is the number of proxies in front of the API. If it is too low, all visitors seem to have the same address and share one rate limit. If it is too high, a visitor can make up an address and get around the limits.

### Run three API servers

```sh
npm run cluster:up        # stop "npm run dev" first, because this uses the same port
npm run cluster:down
```

This builds the API as a Docker image and starts it three times, with Nginx in front at http://localhost:4000. The web app and `npm run stripe:listen` work without any changes. The servers read `.env`, so they use the same database as `npm run dev`. They do not see code changes until you run `cluster:up` again. The fake payment provider cannot be used this way, so set `PAYMENT_PROVIDER=stripe` to try payments.

- **See who answers:** every response has an `X-Served-By` header, and `docker compose logs -f nginx` shows the server for each request.
- **Stop one:** `docker compose stop api-2` lets it finish its requests first. `docker compose kill api-2` is like a crash. `docker compose start api-2` brings it back.

Nginx sends requests to the servers in turn. If it cannot reach one, the next server gets the request. If a server crashes in the middle of a `POST`, the browser gets an error, because Nginx cannot know if it was already carried out. Holding the same seats again is safe, and so are releasing them and a payment with the same `Idempotency-Key`. The web app therefore repeats these three by itself, up to 3 times, before it shows an error.

The servers share their rate limits through Redis, so asking a different server does not give anyone more tries.

### Share database connections with PgBouncer

Every API server keeps its own connections to PostgreSQL, up to `DATABASE_POOL_SIZE`. PostgreSQL starts a process for each one and refuses new ones above a limit, 100 by default. With PgBouncer in between, a server only uses a real connection while a transaction is running, so many servers can share a few.

PgBouncer can give every transaction another connection, so the code must not depend on keeping one:

- Locks use `pg_advisory_xact_lock` and the search time limit uses a setting that ends with the transaction. The versions that last as long as the connection would stay behind for whoever gets it next.
- Migrations do need one fixed connection. If `DATABASE_URL` goes through PgBouncer, set `DIRECT_DATABASE_URL` to the address without it.

`npm run test:pgbouncer` runs every test through PgBouncer, with a temporary database in Docker. Online there is nothing to install, because Neon has PgBouncer built in: use the address with `-pooler` in the host.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the API and reloads on changes |
| `npm run worker` | Runs only the [background jobs](#background-jobs), apart from the API. Optional: the API runs them itself unless `RUN_JOBS=false`. |
| `npm run pay` | Starts the fake payment provider. Needed to pay while `PAYMENT_PROVIDER` is `fake-pay`. |
| `npm run stripe:listen` | Passes Stripe's messages on to this computer. Needed to pay while `PAYMENT_PROVIDER` is `stripe`. |
| `npm run services:up` / `npm run services:down` | Starts or stops the test inbox, file storage and Redis |
| `npm run cluster:up` / `npm run cluster:down` | Starts or stops three API servers behind Nginx, in Docker |
| `npm run storage:setup` | Creates the bucket for posters, and lets browsers upload to it and everyone read from it. Needed once. |
| `npm run db:migrate` | Creates and applies a migration after `schema.prisma` changes |
| `npm run db:seed` | Creates demo accounts and three events, and prints the sign-in details. Running it again replaces those events, except for the ones that someone has bought tickets for. |
| `npm run check` | Runs lint, type checks and tests. Needs the database and Redis. |
| `npm run test:pgbouncer` | Runs the tests through PgBouncer, with a temporary database in Docker. Needs Docker, but not Neon. |
| `npm run format` | Formats the code |
| `npm run check:invariants` | Looks in the database for things that must never happen, such as a double booking |

Tests use a second database on the same server, named after the first with `_test` added (`neondb_test`). The test run creates it if it is missing.

## Folders

```
fake-pay/        Fake payment provider: a separate server, for development only
load/            Load tests and crash tests
prisma/          Database schema, migrations and demo data
src/
  config/        Environment variables, CORS and mail settings
  errors/        Error classes that are safe to show to users
  lib/           Small helpers with no feature logic: JWT, passwords, logging
  middleware/    Runs before the routes: login check, validation, rate limits
  modules/       One folder per feature
  jobs.ts        Starts the background jobs, for the API and for the worker
  service/       Outside services: cache, email, file storage, messages between servers and payments
  templates/     Email content
  test/          Shared test setup
  generated/     Prisma client. Created by "npm install", never edited.
```

Each module follows the same path:

```
routes → controller → service → repository → database
```

The validator checks input, and the DTO decides which fields go out. Tests sit next to the code they test.

## Responses

```json
{ "success": true, "data": {} }
{ "success": false, "error": { "message": "...", "statusCode": 400 } }
```

An error can also have `details` (which fields were wrong) and `code` (a name the web app can check).

Every answer has an `X-Server-Time` header, in milliseconds. The clock of a device can be minutes off, so the web app corrects its countdowns with it.

## Auth endpoints

| Method and path | What it does |
|---|---|
| `POST /api/auth/register` | Starts a sign-up and emails a code. `role` is `BUYER` (default) or `ORGANIZER`. |
| `POST /api/auth/verify` | Checks the code, creates the account and signs in |
| `POST /api/auth/resend-verification` | Emails a new code |
| `POST /api/auth/login` | Signs in |
| `POST /api/auth/refresh` | Swaps the refresh cookie for a new one and returns `accessToken` and `userId` |
| `POST /api/auth/logout` | Signs out this device |
| `POST /api/auth/forgot-password` | Emails a reset code and returns a `resetToken` |
| `POST /api/auth/reset-password` | Takes `resetToken`, `otp` and `newPassword`. Sets the password and signs out every device. |
| `PATCH /api/auth/change-password` | Changes the password and signs out every device |
| `GET /api/auth/devices` | The devices the account is signed in on, with the one that is asking marked |
| `DELETE /api/auth/devices/:id` | Signs out one device |
| `DELETE /api/auth/devices` | Signs out every device except the one that is asking |
| `GET /api/users/me` | Returns the signed-in user |
| `PATCH /api/users/me` | Changes the name: `{ "name": "..." }`, or `null` to remove it |
| `POST /api/users/me/organizer` | Turns a buyer into an organizer. There is no way back. |

Access tokens last 15 minutes and go in the `Authorization: Bearer` header. The refresh token lasts 7 days, in a cookie that JavaScript cannot read.

- **Every refresh swaps the token for a new one.** If a token comes back after a newer one was already used, one of the two was probably stolen, and every device is signed out.
- **Several tabs can refresh at the same moment.** For 60 seconds, the old token gets the same new token again. We only store hashes, so the new token is calculated from the old one and the server's secret, and any server gets the same result.
- **An answer that gets lost does not sign anyone out,** for example when someone reloads the page at that moment. The browser still has the old token, so it gets the next one, and the token from the lost answer is marked. If that one ever shows up, someone else has it, and every device is signed out.
- **A stolen token is not always noticed at once.** If a thief uses it first, we find out when the owner's device refreshes the next time.
- **All tabs of a browser share one cookie.** The web app compares `userId` with the account it shows. If someone signed in with another account in another tab, it loads the page again and does not send the request.
- **A device keeps the same ID when its token is swapped,** so it stays one entry in the list. Its name comes from what the browser says about itself. That can be made up, so it is a hint and not proof.
- **Signing out a device works at once.** Its refresh token is deleted, and every access token of the account stops working. The devices that stay signed in fetch a new one without anybody noticing.
- **A device that is renewing its token at that moment is signed out too.** Both lock the account's row in the database first, so one waits for the other.
- **A signed-out device that comes back is not taken for a thief.** Its tokens are gone and not marked as swapped, so they do not set off the alarm above.
- **A reset code only works together with its `resetToken`,** so only in the browser that asked for it. Each token allows 5 guesses, so a stranger who guesses wrong does not use up the owner's guesses.
- **All browsers together get 100 guesses a day for one account.** There are a million codes, so guessing has a chance of about 1 in 10,000 a day. The price is that a stranger who wastes all 100 blocks password resets for that account until the day is over. Signing in still works.
- **An email without an account gets the same answer,** with a token that leads nowhere.
- **One address gets a code at most once a minute,** and after 5 in an hour only every 8 minutes. Whoever asks for a reset in between shares the code from the last email, because it still works.
- **After every password change, the account gets an email,** so the owner notices if it was someone else.

## Event endpoints

| Method and path | Who | What it does |
|---|---|---|
| `GET /api/events?q=&category=&before=&cursor=&limit=` | Anyone | Upcoming published events, soonest first. Every word in `q` must appear in the title, venue or city. |
| `GET /api/events/:id` | Anyone | One published event |
| `GET /api/organizer/events` | Organizer | Their own events, drafts included |
| `GET /api/organizer/events/:id` | Organizer | One of their own events |
| `GET /api/organizer/events/:id/stats` | Organizer | Seats sold, held and free, and revenue, in total and per price tier |
| `POST /api/organizer/events` | Organizer | Creates a draft with all its seats. `EVENT_LIMIT` (422) with 100 drafts and upcoming events. |
| `PATCH /api/organizer/events/:id` | Organizer | Changes a draft. A new `layout` replaces every seat. |
| `DELETE /api/organizer/events/:id` | Organizer | Deletes a draft with its seats and poster. `EVENT_PUBLISHED` (409) for a published event. |
| `POST /api/organizer/events/:id/publish` | Organizer | Makes the event public. It cannot be changed afterwards. |
| `PUT /api/organizer/events/:id/sales` | Organizer | Pauses ticket sales or lets them go on: `{ "paused": true }`. `EVENT_NOT_PUBLISHED` (409) for a draft. |
| `PUT /api/organizer/events/:id/waiting-room` | Organizer | Turns the waiting room on or off: `{ "enabled": true }`. Refused with `SALE_STARTED` (409) once the sale of a published event is open. |
| `POST /api/organizer/events/:id/poster/upload` | Organizer | Returns a link for uploading a poster: `{ "contentType": "image/jpeg", "size": 240000 }`, with the size in bytes |
| `PUT /api/organizer/events/:id/poster` | Organizer | Checks the uploaded file and makes it the poster: `{ "key": "..." }` |
| `DELETE /api/organizer/events/:id/poster` | Organizer | Removes the poster |

The organizer describes blocks of seats, and the server creates each seat (5,000 at most). Prices are in paise, so `150000` is ₹1,500.

```json
{
  "title": "Mumbai Nights",
  "category": "CONCERT",
  "venue": "Harbour Arena",
  "city": "Mumbai",
  "startsAt": "2027-03-14T19:00:00+05:30",
  "salesOpenAt": "2027-02-01T10:00:00+05:30",
  "timeZone": "Asia/Kolkata",
  "layout": {
    "priceTiers": [
      { "name": "Gold", "price": 300000 },
      { "name": "Silver", "price": 150000 }
    ],
    "sections": [
      { "name": "Front", "tier": "Gold", "rows": 5, "seatsPerRow": 20 },
      { "name": "Back", "tier": "Silver", "rows": 10, "seatsPerRow": 20 }
    ]
  }
}
```

**Times.** Every moment is stored in UTC. `timeZone` is where the venue is, and `Asia/Kolkata` if it is left out. The web app and the PDFs show the times of an event as the clocks at the venue show them, and add the name of the zone for visitors from elsewhere. An offset such as `+05:30` is refused, because it is wrong for half of the year in many places.

**Pausing sales** is for when something is wrong with an event that is on sale. Nobody can hold seats (`SALES_PAUSED`), nobody is let in from the waiting room, and returned tickets are not offered. Tickets that were sold stay valid, and people who are holding seats can still pay. The time of people who were already let in from the waiting room runs on.

### Cache

Event pages, lists and searches are kept in Redis as finished JSON for 30 seconds, so a popular page is not built again for every visitor. The seat map, bookings and an organizer's own pages are never cached.

- **Changes show up at once.** Publishing an event or changing its poster gives the saved answers a new version, and the old ones are never read again. Deleting them would not be enough, because a slow request could still save what it read before the change.
- **One request builds a missing page.** Others that need the same page wait for it, so an expired page does not send a crowd to the database. Each API process does this for itself.
- **Redis is optional.** If it is down or takes longer than 250 ms, the answer comes from PostgreSQL. If it cannot be reached during a change, an old answer can stay for up to 30 seconds.

`cache_requests_total` in `/metrics` counts answers that were found, missing, or not looked up because Redis was away.

### Posters

Images do not pass through the API, and they are not stored in the database:

1. The organizer asks for an upload link and says how big the file is, at most 5 MB. The link is a presigned URL that works for 5 minutes, for one file of one type (JPEG, PNG or WebP). Type and size are part of its signature, so storage itself refuses anything else.
2. The browser sends the file straight to file storage with `PUT`.
3. The organizer tells the API the upload is done. The API then checks what storage really received: at most 5 MB, and an image of the promised type, judged by its first bytes and not by its name. A file that fails is deleted.
4. The API copies the file from the private `uploads/` folder to the public `events/` folder, and checks the copy as well. The upload link still works for a few minutes, but it can never reach the copy, so nobody can swap a poster after it was checked.

Without file storage, set `POSTERS_ENABLED=false`. Uploads are then refused, and `canUploadPoster` tells the web app to leave them out. The version that goes online runs like this.

The event only stores the file's key. `posterUrl` in the answers is `STORAGE_PUBLIC_URL` plus that key, so a CDN can be put in front of storage without changing any code. A poster can still change after the event is published, because it affects neither seats nor prices.

| Error code | Status | Meaning |
|---|---|---|
| `POSTER_MISSING` | 422 | No file has arrived at the upload link yet |
| `POSTER_TOO_LARGE` | 422 | The file is over 5 MB |
| `POSTER_INVALID` | 422 | The file is not an image of the type that was promised |
| `STORAGE_UNAVAILABLE` | 503 | File storage is not answering. Safe to try again. |

## Waiting room endpoints

For events that sell out fast. Only people who have been let in can hold seats.

| Method and path | Who | What it does |
|---|---|---|
| `POST /api/events/:id/waiting-room` | Signed in | Joins the waiting room. Joining again changes nothing. |
| `GET /api/events/:id/waiting-room` | Signed in | Your status, your place in line and how many people are ahead of you |
| `POST /api/events/:id/waiting-room/enter` | Signed in | Comes in once it is your turn. You then have 10 minutes to hold seats. |
| `DELETE /api/events/:id/waiting-room` | Signed in | Gives up your place |
| `GET /api/events/:id/waiting-room/stream` | Anyone | Says when the line moves, as server-sent events |

| Error code | Status | Meaning |
|---|---|---|
| `NO_WAITING_ROOM` | 409 | The organizer has not turned it on for this event |
| `NOT_YOUR_TURN` | 403 | Coming in or holding seats without being let in, or after the time has run out |
| `WAITING_ROOM_NOT_OPEN` | 403 | It opens an hour before ticket sales. `details` has the time. |
| `SALE_CLOSED` | 403 | The event has already started |
| `DEMO_ONLY` | 403 | The event belongs to the rush demo |

A unique index allows one entry per person and event, so sending many requests does not help. Joining only adds a row, which keeps it cheap when many people arrive at once.

### How people are let in

One API server leads, and does this every second for each event that is on sale:

1. **Give out places.** Everyone who joined before the sale gets a random place, all in one step. Later arrivals go behind them, first come first served.
2. **Let the next people in.** At most 200 people pick seats at the same time, and never more than there are free seats. Someone who holds seats is no longer picking, so the next person can come in.

Whoever is let in has 2 minutes to come in, and then 10 minutes to hold seats. After that, or after paying, their turn is over and they can only join again at the back. Nothing has to run at that moment: a turn simply stops counting when its time is up. The numbers are in `waiting-room.constants.ts`. They are first guesses and have not been measured yet.

**Known limit:** someone who is let in but does not come keeps their place for 2 minutes. If the last few free seats are waiting for such people, the line stands still until their time is over.

### Live news

`/waiting-room/stream` sends the same small message to everyone when something changes: `{ nextPlace, lastPlace, seats }`. It says nothing about any person.

- A browser works out from `nextPlace` how many people are ahead. It only asks for its own status when its place or its turn may have come, after a random wait of up to 2.5 seconds, so everyone does not ask in the same moment. If the stream breaks, it asks every 30 seconds.
- While someone is watching, each server reads the line once a second, however many people are waiting. Every server does this for itself, so no messages between servers are needed.
- `seats` is `ALL_HELD` while unpaid seats can still come back, and `SOLD_OUT` only when every seat is paid for.

### How the leader is chosen

The `leases` table has a row that says which server leads and until when (`src/lib/lease.ts`).

- The leader extends it every second. If it crashes, another server takes over within about 6 seconds. After a normal shutdown it takes about a second.
- **A server can freeze and wake up later, still believing that it leads.** Every new leader gets a higher number. Each change to the line checks that number in the same SQL statement, so the old leader's changes are refused.
- PostgreSQL's own locks for a session would not work here, because PgBouncer gives each transaction a different connection.
- Several servers without a leader could be made safe with row locks as well. The leader saves them from all doing the same work.

## Booking endpoints

| Method and path | Who | What it does |
|---|---|---|
| `GET /api/events/:id/seats` | Anyone | Every seat of the event, with its ID and status |
| `GET /api/events/:id/seats/stream` | Anyone | The same, and then every change as it happens |
| `POST /api/events/:id/holds` | Signed in | Holds seats for 10 minutes: `{ "seatIds": [101, 102] }`. All of them or none. |
| `GET /api/bookings?eventId=` | Signed in | Your latest 50 bookings, newest first. `eventId` is optional. |
| `GET /api/bookings/:id` | Owner | One booking, with its payment and refunds if it has them |
| `DELETE /api/bookings/:id` | Owner | Releases unpaid seats early. For a returned ticket, it says no to the offer. |
| `POST /api/bookings/:id/payment` | Owner | Returns a `checkoutUrl` to pay at. Needs an `Idempotency-Key` header. |
| `POST /api/bookings/:id/payment/check` | Owner | Asks the payment provider right away whether the booking was paid. Safe to repeat. |
| `GET /api/tickets` | Signed in | Your tickets, soonest event first |
| `GET /api/tickets/:id` | Owner | One ticket |
| `GET /api/tickets/pdf?eventId=` | Signed in | All your tickets for one event in one PDF, with a page for each |
| `GET /api/tickets/:id/pdf` | Owner | One ticket as a PDF |
| `POST /api/tickets/:id/share` | Owner | Creates a link that gives the ticket to a friend. Turns off the one before. |
| `DELETE /api/tickets/:id/share` | Owner | Turns the link off |
| `POST /api/ticket-claims/preview` | Anyone with the link | The event and the seat: `{ "token": "..." }` |
| `POST /api/ticket-claims` | Signed in | Claims the ticket: `{ "token": "..." }` |
| `GET /api/tickets/:id/return` | Owner | Whether the ticket can be returned, until when, for how much, and how many people are waiting |
| `POST /api/tickets/:id/return` | Owner | Offers the ticket to the waitlist. Doing it again changes nothing. |
| `DELETE /api/tickets/:id/return` | Owner | Takes it off offer again. If someone is deciding about it, they are the last one who can buy it, and `isEnding` is true until then. |
| `GET /api/events/:id/waitlist` | Signed in | Your status, how many people are ahead of you, and the ticket that is offered to you, if there is one |
| `POST /api/events/:id/waitlist` | Signed in | Joins the waitlist. Joining again changes nothing. |
| `DELETE /api/events/:id/waitlist` | Signed in | Gives up your place |
| `POST /api/return-offers/:id/booking` | Whoever it was offered to | Creates the booking to pay for, which ends together with the offer. Doing it again returns the same one. |
| `DELETE /api/return-offers/:id` | Whoever it was offered to | Says no to a returned ticket. Doing it again changes nothing. |
| `POST /api/organizer/events/:id/check-ins` | Organizer of the event | Lets one person in: `{ "code": "...", "checkInId": "a new UUID" }`. The same `checkInId` again gets the same answer. `others` lists the unused tickets that the same person has. |
| `POST /api/organizer/events/:id/check-ins/:checkInId/group` | Organizer of the event | Also lets in everyone in `others` |
| `DELETE /api/organizer/events/:id/check-ins/:checkInId` | Organizer of the event | Takes back a scan with everyone it let in. Doing it again changes nothing. |
| `GET /api/organizer/events/:id/check-ins` | Organizer of the event | How many tickets there are, how many were used, and when check-in opens |
| `POST /api/webhooks/fake-pay` or `/stripe` | Payment provider | Reports a payment. Must be signed. |

| Error code | Status | Meaning |
|---|---|---|
| `SEAT_TAKEN` | 409 | At least one of the seats is held or sold. `details` lists which. |
| `ACTIVE_HOLD_EXISTS` | 409 | This person is already holding other seats for the event. `details` has the booking ID. |
| `TICKET_LIMIT` | 422 | More tickets than one person can have for the event, counting the ones they already bought |
| `HOLD_LIMIT` | 429 | 3 unpaid holds for the event in an hour. `Retry-After` says how long to wait. |
| `SALE_NOT_OPEN` | 403 | Sales have not opened yet |
| `SALE_CLOSED` | 403 | The event has already started |
| `SALES_PAUSED` | 403 | The organizer has paused ticket sales |
| `BOOKING_CONFIRMED` | 409 | A paid booking cannot be released |
| `HOLD_EXPIRED` | 409 | Less than a minute is left to pay, or the seats were released |
| `IDEMPOTENCY_KEY_REQUIRED` | 400 | The `Idempotency-Key` header is missing or too short |
| `REQUEST_IN_PROGRESS` | 409 | The same request is still running. Try again after `Retry-After`. |
| `IDEMPOTENCY_KEY_REUSED` | 422 | The key was already used for a different request |
| `PAYMENT_UNAVAILABLE` | 503 | The payment provider is not answering. Safe to try again. |
| `LINK_USED` | 409 | Someone has already claimed the ticket |
| `LINK_TURNED_OFF` | 409 | The owner turned the link off or created a new one |
| `LINK_EXPIRED` | 409 | The 48 hours are over, or the event has started |
| `OWN_TICKET` | 409 | The owner tried to claim their own ticket |
| `EVENT_STARTED` | 403 | A ticket cannot be shared any more once the event has started |
| `TICKET_LISTED` | 409 | A ticket that is on offer for return cannot be shared |
| `TICKET_SHARED` | 409 | A ticket with a working link cannot be returned |
| `NOT_THE_BUYER` | 403 | Only the person who paid for a ticket can return it |
| `RETURNS_CLOSED` | 403 | The event starts in less than 24 hours |
| `WAITLIST_CLOSED` | 403 | The same, for joining the waitlist |
| `SEATS_AVAILABLE` | 409 | There are free seats, so there is nothing to wait for |
| `OFFER_OVER` | 409 | The 10 minutes to buy the ticket have run out, or it was passed on |
| `TICKET_INVALID` | 422 | We never made this code, or a typed code is not for this event |
| `TICKET_FOR_OTHER_EVENT` | 409 | A real ticket, but for another event |
| `TICKET_OUTDATED` | 409 | The code is from before a friend got the ticket |
| `TICKET_RETURNED` | 409 | The ticket was returned, and someone else has bought the seat |
| `TICKET_USED` | 409 | Someone has already come in with this ticket. At check-in, `details` has the seat and the time. |
| `CHECK_IN_NOT_OPEN` | 403 | The event starts in more than 24 hours |
| `CHECK_IN_UNDONE` | 409 | A group cannot come in with a scan that was taken back |
| `DEVICE_UNKNOWN` | 409 | The request to sign out every other device came without the cookie that tells which one to keep |
| `TOO_MANY_STREAMS` | 429 or 503 | Too many live connections from one address (429), or on this server (503) |
| `BUSY` | 503 | The database is overloaded. Safe to try again. |

## Rush demo endpoints

The page `/demo` in the web app shows a sale selling out in about a minute, without an account. `DEMO_ENABLED=false` turns it off.

| Method and path | Who | What it does |
|---|---|---|
| `POST /api/demo/rush` | Anyone | Starts a run, or returns the one that is already going on. `DEMO_COOLDOWN` (429) until a minute after the last run has ended. |
| `GET /api/demo/rush` | Anyone | The latest run and its numbers |

- **What is real:** the waiting room, its leader, the seat locks, the bookings, the tickets and the live seat map. It is the same code that real buyers use.
- **What is simulated:** the buyers (`DEMO_BUYERS`) and 20 bots run inside the API server, so nothing goes over the network. Payments skip the payment provider. They do only a few things at a time, which leaves database connections for real visitors. This is a demonstration and not a load test.
- **How long it takes depends on the database connections, not on the size of the crowd.** With the API on a laptop and the database on Neon, a run took 113 seconds with 1,000 buyers and 111 with 500. With `DATABASE_POOL_SIZE=20` in place of 10, 1,000 buyers took 65 seconds. On the live site, where the server and the database are in the same region, 1,000 buyers took 34 seconds, and 95% of the holds were answered within 988 ms. These are single runs. A run is stopped after 2 minutes.
- **One run at a time,** on all servers together. Starting is a single SQL statement on a single row, so many clicks at once start only one.
- The event is hidden from the lists and only simulated people can join it, because the next run deletes it.

### Live seat map

`/seats/stream` uses server-sent events, which a browser reads with `EventSource`. It sends three kinds of messages:

- `snapshot`, once per connection: `{ serverTime, seats }`, with every seat.
- `changes`: a list of `{ id, status, holdExpiresAt, version }`.
- `heartbeat`, every 20 seconds. The waiting room's stream sends it too.

`EventSource` reconnects by itself, but not after an answer like 429 or 503, and it may not notice a connection that died while a laptop slept. So the web app (`frontend/src/lib/live-stream.ts`) opens a new one after a growing wait, and also when it has heard nothing for 60 seconds.

Ignore a change if its `version` is not higher than the one you have, because messages can arrive out of order. Nothing is sent when a hold runs out: show the seat as available once `holdExpiresAt` has passed, counting from `serverTime`.

The map is only for display. Booking always checks the database.

**People who open the map at the same moment share one read of the seats.** Nobody gets a read that had already started when they asked. It could be from before a change that was sent just before they were listening, and they would never hear about it.

**With several API servers**, a buyer can be connected to one server while a seat is booked on another. The server that saves the booking tells its own browsers, and sends the change through Redis pub/sub to the other servers, which tell theirs.

- Redis does not keep these messages. A server that lost its connection reads the seats of every event being watched from PostgreSQL once it is back, and sends them to its browsers.
- Without Redis, booking still works. Maps then only show changes made on their own server until they reconnect.
- If a server crashes right after saving a booking, before it has told anyone, other maps show the old state until that seat changes again or the page is loaded again. Trying to book it is still refused.

### Rate limits

Signing in, signing up, and everything that sends or checks an emailed code are limited per address, and per address and account. Every module keeps its limits in its own `*.rate-limits.ts` file. For signing in, they are:

| Action | Per address | Per address and account |
|---|---|---|
| Signing in | 300 in 15 minutes | 10 in 15 minutes |
| Starting a sign-up | 200 an hour | 5 an hour |
| Checking a sign-up code | 300 in 15 minutes | 10 in 15 minutes |
| Sending a sign-up code again | 200 an hour | 5 an hour |
| Asking for a reset code | 60 an hour | 5 an hour |
| Setting a new password with a code | 50 in 15 minutes | 10 in 15 minutes |

Changing the password is limited to 10 in 15 minutes per person, and refreshing to 60 a minute per person. For everything else, they are:

| Action | Limit | Counted per |
|---|---|---|
| Searching for words | 120 a minute | address |
| Opening a seat map | 300 a minute | address |
| Joining a waiting room | 30 a minute | person |
| Watching a waiting room | 300 a minute | address |
| Starting the rush demo | 20 a minute | address |
| Watching the numbers of the rush demo | 1,200 a minute | address |
| Holding seats | 30 a minute | person |
| Starting a payment | 30 a minute | person |
| Checking a payment after coming back | 30 a minute | person |
| Sharing or claiming a ticket | 30 a minute | person |
| Looking at a shared ticket | 120 a minute | address |
| Offering a ticket for return | 30 a minute | person |
| Joining a waitlist | 30 a minute | person |
| Downloading a ticket as a PDF | 30 a minute | person |
| Checking in tickets | 1,200 a minute | organizer |
| Creating or changing an event, or its waiting room | 60 an hour | person |
| Uploading a poster | 30 an hour | person |
| Changing the name or becoming an organizer | 30 in 15 minutes | person |
| Signing out other devices | 60 in 15 minutes | person |

Many people can share one address, for example on a campus. That is why buying is counted per person, and why the limits per address are high. An IPv6 connection usually gets a whole block of addresses, so all addresses in one /64 block count as one.

Live connections stay open, so they have limits of their own on top: 500 at a time from one address, and 10,000 on one server. Each server counts for itself. The numbers are first guesses, and the server has not been tested with more than 1,000.

- **All API servers share one count in Redis.** Adding one and reading the result is a single step there, so requests that arrive at the same moment cannot slip through.
- **Without Redis, every server counts for itself.** Three servers then allow up to three times as much, but the limits are never off. If Redis restarts empty, the counts start again.
- **No email address or registration token is kept in Redis,** only a hash.

### Ticket QR codes

A ticket's `qrCode` is the text to put in the QR code: `ticketId.version.signature`. It is signed with `TICKET_SECRET`, so nobody can make one up. If `TICKET_SECRET` changes, every QR code that was already saved or printed stops being valid.

A ticket also has a `manualCode` of 16 characters, for when the QR code cannot be scanned. The first half finds the ticket, and the second half is a shorter signature. Both codes change together.

### Tickets as PDFs

- **A PDF is made when someone asks for it, and never stored.** It always has the current code, only the owner can get it, and there are no private files to protect or delete. An old PDF of a ticket that was shared or returned is refused at the door, like any other old code.
- **Every PDF shares two fonts that are loaded once per server.** Loading them for every PDF took about 230 ms, in which the server could do nothing else. Now one takes about 24 ms, measured on a laptop. Only the first PDF after a start takes longer.
- **The font is Noto Sans,** which can write Latin, Greek, Cyrillic and Devanagari letters. Names in other scripts show up as empty boxes. Its license is next to the font files in `src/templates/pdf/fonts/`.

### Sharing a ticket

The owner creates a link and sends it to a friend. The friend signs in and claims the ticket.

- **One owner and one QR code at any time.** Claiming locks the ticket. One transaction then changes the owner, raises the QR version and marks the link as used, so the old code stops being valid at the moment the new one starts. If several people claim at once, the first one gets it.
- **Claiming twice is safe.** If the answer gets lost, the same friend can ask again and nothing changes a second time.
- **The link is a secret.** It is random, works once and runs out after 48 hours, or when the event starts. We store only a hash of it, so it cannot be shown again. The secret comes after a `#`, a part of the address that browsers do not send, and the web app passes it on in the request body. It therefore stays out of the logs.
- **Sharing does not get around the ticket limit.** A shared ticket still counts for the person who bought it. The friend can have more than the limit, because we only count what people buy.
- **Every change is written to `ticket_history`,** in the same transaction. A trigger refuses to change a row there. `npm run check:invariants` compares the last entry of each ticket with its owner and QR version.

**Known limit:** we cannot see if someone asks for money before they send a link.

### Returning a ticket and the waitlist

- **The owner risks nothing.** A ticket on offer stays theirs, with the same QR code, until someone else has paid for it.
- **Only the person who paid can return a ticket,** because the refund goes to them. A friend who got it through a link has to share it back first.
- **A ticket is never shared and on offer at the same time.** Both changes lock the ticket first, so if they arrive together, one of them is refused. A unique index allows only one open offer per ticket.
- **The waitlist is first come, first served.** Every person has one row per event, so sending many requests does not help. Someone who leaves and joins again starts at the back.
- **Both close 24 hours before the event.** Nothing has to run at that moment: an offer simply stops counting.

A job on every server hands out the tickets every 5 seconds:

- **One person at a time has 10 minutes to buy it.** The ticket goes to whoever has waited longest. It skips the seller, people who said no to this ticket, and people who already have as many tickets as the event allows.
- **Saying no keeps your place. Letting the time run out does not.** Otherwise someone who is not looking would hold up every returned ticket for 10 minutes. They can join again at the back.
- **Nobody loses their place because of our email.** If it never went out, or with less than 5 minutes left, a missed offer costs nothing. The ticket is offered to the others first, so it does not wait for the same person again and again.
- **No leader is needed.** A server locks the event while it hands out one of its tickets, and other servers skip that event in the meantime. If a server crashes, the lock ends with its transaction, and the next server carries on. Two unique indexes are the last line of defence: one open offer per ticket, and one per person.
- **The time ends on its own.** An offer stops counting at `expiresAt`, even if no job is running at that moment.
- **The seller can always take the ticket back, but not from under someone's nose.** The person who is deciding keeps the time they were promised, and nobody is asked after them. Otherwise a long waitlist could keep the seller from ever getting the ticket back. Taking it back and handing it out both lock the ticket, so the seller always knows if someone can still buy it.
- **Every offer is also sent by email,** through the [outbox](#background-jobs). Nobody is written to in the last minute of their offer.
- **The last offer starts 10 minutes before returns close,** so everybody gets the full time.

Buying the ticket works like any other booking, with the same payment page and the same webhook. The difference is that the seat stays with the seller until the money has arrived:

- **The swap is one transaction.** It ends the seller's ticket, moves the seat to the buyer's booking, creates a new ticket with a new QR code, and saves that we owe the seller their money. A crash leaves either all of it or nothing, so the seat always has exactly one valid ticket.
- **The seller gets back what they paid for that seat,** and an email that says so. The job for refunds sends the money. A booking with several tickets can have one refund for each of them, and a unique index allows only one per ticket.
- **The offer decides, not the clock of the payment page.** An offer that ran out is closed within seconds. If a payment is confirmed after that, after the seller took the ticket back, or after returns have closed, the buyer gets a full refund and the seller keeps the ticket.
- **These bookings do not count as one of the 3 unpaid holds,** because nobody can choose to be offered a ticket. The ticket limit still applies.
- **`npm run check:invariants` checks the result:** one valid ticket for each sold seat, a refund for each ticket that was sold on and for no other, and nobody gets back more than they paid.

**Known limits:**

- The waitlist is only for returned tickets. If someone lets go of seats without paying, they go back on the seat map for everyone. People on the waitlist are not asked first.

### Checking in at the door

The organizer opens the check-in page of the event and scans QR codes with the camera, or types the code of a ticket.

- **A ticket lets one person in.** Checking in locks the ticket, so if several doors scan it at the same moment, one accepts it. The others see that it was used, and when.
- **Asking again is safe.** The app gives every scan its own ID, which is saved with the ticket. If the answer gets lost and the app repeats the scan, the guest is let in and not told that their ticket was used. Another scan of the same ticket has another ID and is refused.
- **A group can come in with one scan.** If the same person has more unused tickets for the event, the page offers to let in all of them. Every seat still has its own ticket. A ticket with a working link is left out, because a friend is supposed to come with it.
- **A mistake can be taken back.** "Undo" makes the tickets of the last scan usable again, and `ticket_history` keeps both the scan and the undo.
- **The line keeps moving.** After a valid ticket, the page goes on to the next one by itself, unless there is a group to decide about. A refused ticket stays on the screen until someone taps. A code that is still in front of the camera is not read a second time.
- **Old codes are refused.** That covers a code from before the ticket was shared, and a ticket that was returned and sold.
- **It opens 24 hours before the event, at the moment returns close.** A ticket that was used can therefore never be sold on.
- **A used ticket stays with its owner.** It cannot be shared any more, and a link that was still open stops working. Claiming locks the ticket as well, so a friend cannot claim it during a scan.
- **`npm run check:invariants` checks it:** a ticket has at most one check-in that was not undone, and nothing happens to it after that.

**Known limits:**

- It needs a connection. A door without one cannot know what the other doors have accepted.
- A group is everyone whose ticket is still in the same account. Friends who have claimed theirs come in with their own code.
- Everyone at the doors uses the organizer's own account. There are no separate accounts for staff.
- Browsers only allow the camera on `localhost` and on pages with HTTPS.

### Background jobs

Some work has nobody waiting for it: emails, refunds, asking the payment provider about payments, handing out returned tickets, and deleting old records, such as payment messages after 30 days. Every API server does it on the side. To keep it away from the servers that answer visitors, start them with `RUN_JOBS=false` and run `npm run worker`. Several workers can run at once. If no worker is running, the work waits in the database.

**Emails use an outbox.** When a change needs an email, a row in `outbox_emails` is saved in the same transaction. A job sends it a few seconds later.

- **There is never one without the other.** If the server crashes before the transaction ends, neither the sale nor the email exists. If it crashes after, both do, and any server can send it.
- **Several servers share the work.** Each one takes up to 10 rows with `FOR UPDATE SKIP LOCKED`, so no two take the same row.
- **A crash only delays an email.** Taking a row moves its next try a minute ahead. If the server dies before it has sent the email, another one takes the row after that minute.
- **An email that fails is tried again** after 1, 2, 4 minutes and so on, up to an hour. After 12 tries, which take about 6 hours, it is marked as `FAILED` and stays in the table for a month.
- **The text is written when it is sent.** An offer that is over by then is skipped, and the minutes that are left are right even after a delay.
- **A crash can send an email twice, but never lose it.** If a server crashes after the mail server took the email and before we saved that, it is sent again. No email system can rule out both.

| Email | When |
|---|---|
| `TICKET_OFFER` | A returned ticket is offered to someone on the waitlist |
| `TICKET_SOLD` | A returned ticket is sold, and the seller gets their money back |
| `PAYMENT_REFUNDED` | Someone paid, but could not have the seats |
| `PASSWORD_CHANGED` | The password was changed or reset |

**Why PostgreSQL and not a queue like BullMQ:** the row has to be saved together with the sale, so it has to be in the same database. A queue in Redis would come on top of the outbox and not in place of it. Our Redis also keeps nothing on disk and drops old entries when it is full. That suits a cache, but a queue would lose emails. For many thousands of jobs a second, a separate queue would be worth it.

**Not in the outbox:** the codes for signing up and resetting a password. We only store a hash of a code, and the outbox would need the code itself. If such an email gets lost, the person asks for a new code.

### How a double booking is prevented

Holding seats is one transaction in `bookings.service.ts`:

1. Lock this buyer for this event, so parallel requests cannot get around the limits.
2. Lock the seats in ID order, then check them. Nobody can change them until the transaction ends.
3. Check the limits, end any expired holds on the seats, and save the booking.

Before that, requests for the same seat take turns inside each API server (`bookings.turns.ts`). One takes a quick look without locks and then tries for the seat, while the others wait for its result. In a rush, one look can turn all of them away. This only saves work: several servers can still try for the same seat at once, and the locks decide.

If the code ever gets this wrong, a unique index in PostgreSQL still refuses a second active booking for a seat.

Every transaction that changes seats takes its locks in the same order: buyer, ticket, return offer, seats, bookings, payments. Otherwise two of them could wait for each other forever.

### Payment providers

`PAYMENT_PROVIDER` chooses who takes the payments. The rest of the code only knows the `PaymentProvider` interface in `src/service/payment/`.

- **`fake-pay`** (the default) is our own small server. Tests and load tests always use it, because it can repeat, delay or lose its messages on purpose.
- **`stripe`** uses Stripe's hosted checkout page in a sandbox. The API refuses to start with a key that is not a sandbox key, so real money can never move.

To use Stripe, install the [Stripe CLI](https://docs.stripe.com/stripe-cli) and run `stripe login`. Set `STRIPE_SECRET_KEY` in `.env`, run `npm run stripe:listen`, and copy the `whsec_...` value it shows into `STRIPE_WEBHOOK_SECRET`. Pay with the test card `4000 0035 6000 0008`, any future date and any CVC.

### How every payment ends in tickets or a refund

1. The web app asks for a checkout page with a random `Idempotency-Key`. Sending the same key again returns the same answer, and a booking never has more than one payment.
2. The buyer pays on the provider's page. Coming back from that page proves nothing. After paying, the address has `?checkout=done`, which makes the page say that it is waiting, and makes our server ask the provider at once whether the money arrived. Only that answer or step 3 counts. The page can be opened until `payBefore`, a minute before the hold runs out.
3. The provider sends a signed webhook. In one transaction we save its ID, lock the seats, and then either confirm the booking and create the tickets, or save a refund for the full amount. For a [returned ticket](#returning-a-ticket-and-the-waitlist), it locks the ticket and the offer first. A webhook with an ID we already have is ignored. Whichever comes first settles the payment, our own question or the webhook, and the other one changes nothing.
4. When the hold runs out or the buyer releases the seats, the provider's page is closed, so nobody pays for seats they no longer have.
5. Someone can still pay in the seconds before the page closes. They get tickets if nobody else has taken the seats, and a refund if somebody has or if they had released them.

Two [background jobs](#background-jobs) run every 10 seconds:

- **Refunds** are sent, and tried again until the provider says that the money was sent back. A refund that is still pending there is not shown as done.
- **Open payments** are checked with the provider after 2 minutes, in case a webhook never arrived and the buyer never came back. The checkout pages of holds that are over are closed.

The API was [killed at every one of these steps](#crashes-at-every-step-of-a-payment) to check this.

Not covered: a bank can send a refund back days after Stripe has called it done. Stripe reports that in its dashboard, and FairSeat does not notice it.

## Load tests

These need [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) and Docker:

```sh
npm run load:local            # 1,000 buyers, 1 seat. Use "-- 200" for 200 buyers.
```

This starts a temporary Postgres and the API, lets every buyer ask for the seat at once, looks for double bookings, and removes the database again. It never touches the database in `.env`.

To run the same steps one by one against the database in `.env`, start the API with `npm start`, then in a second terminal:

```sh
npm run load:prepare          # 100 buyers, 1 seat
npm run load:one-seat         # every buyer asks for that seat at once
npm run check:invariants      # looks for double bookings in the database
```

Prepare again before every run. It deletes only the accounts and events of earlier load tests.

To compare one API server with three, and to crash one during the rush:

```sh
npm run load:cluster          # 1,000 buyers. Use "-- 200" for a quick try.
```

It starts its own temporary Nginx, API servers, Redis, PgBouncer and Postgres in Docker. Stop `cluster:up` first, so they do not compete for memory. A buyer who gets an error asks again, as the web app does.

To play a whole sale with a waiting room on three servers, which needs only Docker:

```sh
npm run load:waiting-room     # 1,000 people, 100 seats. Use "-- 500" for a quick try.
```

The people run in Docker too, because connections from Windows were cut once about 1,000 were open. Everyone joins at once and then behaves like the web app: they watch the line, come in when it is their turn, and hold a seat. Meanwhile:

- A bot sends 300 requests for a place and 100 for a seat before its turn.
- The leading server is killed. The one that takes over is frozen for 9 seconds and then woken up.
- The database is checked about ten times a second: nobody is let in out of order, and never more people are picking than there are free seats.

The logs of all the servers are saved in `load/logs`. The rate limits are off in this test, because everyone has the same address. A frozen server rarely wakes up exactly between two steps of letting people in, so that case has its own test in `waiting-room.turns.integration.test.ts`.

To kill the API at every step of a payment, which needs only Docker:

```sh
npm run load:crash
```

It runs the API in a process of its own and the fake payment provider in another, so the provider remembers every payment. `load/crash-points.ts` stops the API right before or after a method, such as the one that sends a refund, and then the process is killed. The code of the API itself knows nothing about this. Everything the servers print is saved in `load/logs/crash-payments.log`.

To see which step of a refused booking uses the most processor time in the API:

```sh
npm run load:steps            # 1,000 buyers. Use "-- 200" for a quick try.
```

It measures a whole rush first, and then each step on its own.

To open the live seat map for many people at once, which needs only Docker:

```sh
npm run load:seat-maps        # up to 1,000 people, 1,000 seats. Use "-- 100" for a quick try.
```

They keep it open while 20 seats are booked. It prints how long they waited for the map and for each change, first with one read of the seats for each person and then with shared reads.

To time event searches, which needs only Docker:

```sh
npm run load:search           # 1,000,000 events. Use "-- 10000" for a quick try.
```

It creates the events in the same kind of temporary database and asks the API for nine different searches, one at a time. It prints the times and saves PostgreSQL's query plans in `load/.data/search-plans.txt`.

To see how many requests per second the API can answer while many people browse and search, which needs k6 as well:

```sh
npm run load:browse           # 100,000 events. Use "-- 1000000" for a million.
```

It runs the same visitors without Redis and then with it, and finally kills Redis while people are browsing.

### 1,000 buyers, 1 seat

The API, k6 and Postgres 17 (in Docker) all ran on one laptop with an AMD Ryzen 5 5500U and Windows 11, using one API process and 10 database connections.

| Run | Got the seat | Told it was taken | Failed | 95% answered within |
|---|---|---|---|---|
| 1 | 1 | 999 | 0 | 7.2 s |
| 2 | 1 | 999 | 0 | 7.5 s |
| 3 | 1 | 999 | 0 | 7.1 s |

The invariant check found no problems after any run. k6 competes with the API for the same processor, so the times would be different on separate machines.

What broke on the way there:

| Problem | Cause | Fix |
|---|---|---|
| 757 of 1,000 buyers could not connect | Windows lets only about 230 new connections wait at once. An empty server had the same limit. | Buyers in the test open the event page first, as real ones do, so they are already connected when the sale starts. |
| 1 of 1,000 requests was cut off | The API closed connections after 5 idle seconds, which can happen just as a request arrives | The API keeps idle connections open for 65 seconds, longer than load balancers usually do |

### One server, three servers, and a crash

`npm run load:cluster` on the same laptop, with 1,000 buyers for 1 seat. Nginx, the API servers, Redis, PgBouncer and PostgreSQL ran in Docker, and k6 ran next to it on Windows. Each server had up to 10 connections to PgBouncer, which shared at most 20 real ones. Both sizes had a warm-up round that does not count.

| API servers | Got the seat | Told it was taken | Had to ask again | 95% answered within | Processor time: API | Processor time: PostgreSQL |
|---|---|---|---|---|---|---|
| 1 | 1 | 999 | 0 | 3.0 s | 6.6 s | 1.9 s |
| 1 | 1 | 999 | 0 | 3.4 s | 7.1 s | 2.1 s |
| 3 | 1 | 999 | 0 | 1.3 s | 10.5 s | 2.1 s |
| 3 | 1 | 999 | 0 | 1.4 s | 9.5 s | 2.3 s |
| 3, and one is killed after 1.0 s | 1 | 999 | 333 | 2.2 s | not measured | not measured |

The invariant check found no problems after any round.

- **Three servers were about 2.4 times as fast**, not 3 times. Everything shares one processor, and together the servers used about 1.5 times as much processor time for the same work. Most of the work is in the API and not in PostgreSQL.
- **The crash cost 333 buyers an error (502).** That is the third of the requests that the killed server was working on. Nginx does not send them to another server, because it cannot know if the booking was already saved. In this test, each of these buyers asked again after about a second and got a proper answer. That is safe, because asking for the same seats again returns the same booking.
- **A cold server struggles.** In the warm-up round with one server, which had just started, 16 buyers first got a 504, because Nginx could not connect to it within 2 seconds. They got an answer when they asked again. It did not happen in any other round with 1,000 buyers.

These times cannot be compared with the table above, where the API ran directly on Windows, in development mode and without Nginx and PgBouncer.

### A sale with a waiting room, and two attacks on its leader

`npm run load:waiting-room` on the same laptop, with 1,000 people, 100 seats and three API servers. Everything ran in Docker, including the people. 50 of them kept their seat, and the others let it go and left. This is a single run.

| What | Result |
|---|---|
| Joining at the same moment, 95% answered within | 2.5 s |
| Place in line shown after the sale opened, 95% within | 4.3 s |
| Everyone had their turn after | 75 s |
| Most people picking at once | 100, for 100 seats |
| New leader after the first one was killed | 5.0 s |
| New leader after the second one was frozen | 5.0 s |
| Live streams cut by the kill, all opened again | 333 |
| Requests that failed (502) and were sent again | 2 of several thousand |

- **Nobody lost their place.** Everyone had exactly one place and one turn. In 643 checks during the sale, people were let in in order, and never more than there were free seats.
- **The bot gained nothing.** Its 300 requests gave it one place, and its 100 tries to hold a seat before its turn were refused.
- **Being early did not help.** The first 100 people to join got place 477 on average. The average of everyone is 500.5.
- **5 seconds is how long a leader's time lasts.** Nobody is let in during that gap, and then the line moves on.
- **The 75 seconds depend on the test.** Its people pick a seat within about a second. Real people take minutes.

What broke on the way there:

| Problem | Cause | Fix |
|---|---|---|
| About 5,000 requests were cut, and 95% knew their place only after 12 s | The people ran on Windows. Connections were cut once about 1,000 were open, probably by Docker Desktop. Nginx never saw them, and the API answered the others in about 0.03 s. | The people run inside Docker, next to Nginx |

### Crashes at every step of a payment

`npm run load:crash` killed the API 38 times on the same laptop: 30 times at an exact step, and 8 times at a random moment while 10 new buyers were busy. This is a single run.

| Killed while | Crashes | How it went on | Everyone ended with |
|---|---|---|---|
| Starting to pay | 5 | The buyer asks again with the same key | Their 2 tickets |
| Handling the provider's message | 6 | The provider sends it again | Their 2 tickets |
| Asking the provider, because the message was lost | 3 | A job asks again | Their 2 tickets |
| Refunding a buyer who had released the seats | 7 | A job sends the refund again with the same key | One full refund |
| Closing the checkout page of someone who never paid | 2 | A job closes it again | Nothing paid, no tickets |
| Swapping a returned ticket | 7 | The provider sends its message again, and a job sends the refund | The buyer has the ticket, and the seller their money |

Of the 80 buyers during the random crashes, 54 got their tickets, 13 got a full refund and 13 never paid.

- **The money is compared with the provider.** What we kept has to be exactly the price of the valid tickets. A payment that ended in nothing and a refund that was sent twice would both break that rule.
- **The hardest moment is right after a refund was sent,** before we have saved that. We cannot know if it went out, so it is sent again with the same key, and the provider does not pay twice.
- **The invariant check found no problems** after all 38 crashes.

What this does not show:

- The payment provider is our own fake one, not Stripe.
- There was one API server and no Redis.
- The waits were skipped. In real life, a buyer who sends the same key again can be told to wait for up to a minute after a crash, a lost message is noticed after about 2 minutes, and a refund is tried again after 30 seconds.

### Making the answer "seat taken" cheaper

In a rush, almost every buyer is only told that the seat is taken. `npm run load:steps` showed what that answer cost the API, with 1,000 buyers and one API process on Windows:

| Step | Processor time before | Processor time after |
|---|---|---|
| Check the sign in token | 1.36 ms | 0.03 ms |
| Load the user | 0.30 ms | 0.22 ms |
| Load the event | 1.16 ms | shared |
| Check the seat | 2.12 ms | shared |
| Everything else | 2.93 ms | 2.86 ms |
| **Whole request** | **7.86 ms** | **3.11 ms** |

What was expensive, and what fixed it:

| Problem | Cause | Fix |
|---|---|---|
| Checking a token took longer than loading the user | `jsonwebtoken` first tries to read a secret given as text as a public key, and fails, on every check | Give it a finished key object. This helps every signed-in request. |
| Every buyer checked the seat in their own transaction | The check came after the transaction had started | Requests for the same seat take turns in each server, and one check answers everyone who is waiting |
| Every buyer loaded the same event | Nothing was shared | Requests at the same moment share one query |

The result with `load:cluster`, as the average of two rounds each:

| API servers | 95% answered within, before | After | Processor time of PostgreSQL, before | After |
|---|---|---|---|---|
| 1 | 5.1 s | 3.2 s | 3.4 s | 2.0 s |
| 3 | 2.6 s | 1.3 s | 4.1 s | 2.2 s |
| 3, and one is killed (one round) | 3.7 s | 2.2 s | not measured | not measured |

Most of what is left is HTTP, JSON and logging. The gain is this large only when many people want the same seat. Buyers who want different seats share less.

### 1,000 people opening the same seat map

`npm run load:seat-maps` on the same laptop, with an event of 1,000 seats, one API process and 10 database connections. Everyone opens the live map at the same moment and keeps it open while 20 seats are booked. Every row is a single run after a warm-up.

| Reads of the seats | People | Failed | Map shown, 95% within | Reads | API processor time | Changes shown, 95% within | Changes lost |
|---|---|---|---|---|---|---|---|
| One for each person | 500 | 0 | 6.1 s | 500 | 9.6 s | 25 ms | 0 |
| One for each person | 1,000 | 3 | 12.1 s | 1,000 | 17.8 s | 37 ms | 0 |
| Shared | 500 | 0 | 0.7 s | 3 | 1.6 s | 26 ms | 0 |
| Shared | 1,000 | 0 | 1.4 s | 3 | 2.5 s | 39 ms | 0 |

- **Reading and converting the seats was the work, not sending them.** With shared reads, the map appeared almost 9 times as fast for 1,000 people.
- **The 3 failures** had waited 10 seconds for a free database connection. The API answered them with a 500. It now says `BUSY` (503) in this case, and the web app asks again by itself.
- **One map with 1,000 seats is 154 KB**, and it is sent uncompressed.

More than 1,000 people were not tested.

### Row locks compared with optimistic locking

`npm run load:compare` runs the same rush six times on the same laptop, after a warm-up round that does not count. The two methods take turns. Only the step that takes the seat differs:

- **Row locks** lock the seat first and then check it, so a second buyer waits.
- **Optimistic locking** checks the seat without a lock, creates the booking, and undoes it if the seat's version has changed in the meantime.

| Method | 95% answered within, per round | Bookings undone per round |
|---|---|---|
| Row locks | 7.4 s, 7.0 s, 6.7 s | 0 |
| Optimistic | 7.1 s, 7.2 s, 6.7 s | 9 |

In every round one buyer got the seat, 999 were told it was taken, and the invariant check found no problems.

There is no clear difference in speed. The API uses 10 database connections, so at most 10 buyers can collide at the same moment, and a quick check turns the others away in both versions. With optimistic locking, 9 of those 10 created a booking that had to be undone.

We keep the row locks. They are just as fast here and do no wasted work. They also make it simpler to give a group all of its seats or none, and to take over seats whose hold has run out, because nothing can change between the check and the booking. This test only covers a rush for a single seat, with one API process.

These rounds were run before requests for the same seat took turns. The comparison still runs without the turns, because nobody would collide otherwise.

### Searching 1 million events

`npm run load:search` on the same laptop, with 1 million published events in the coming year. One person searches at a time, 10 times per search after a warm-up. The times include the API.

"Skipped" is how many events PostgreSQL read and then threw away, according to its query plan. Times are the median, with the slowest in brackets.

| Search | Time before | Time after | Skipped before | Skipped after |
|---|---|---|---|---|
| No search, first page | 11 ms (23) | 11 ms (14) | 0 | 0 |
| No search, halfway down the list | 2,035 ms (2,112) | 12 ms (16) | 500,000 | 1 |
| Common word | 15 ms (26) | 14 ms (16) | 293 | 293 |
| Two words | 32 ms (39) | 29 ms (30) | 2,407 | 2,407 |
| Word, category and date | 17 ms (23) | 15 ms (18) | 802 | 804 |
| Word in 5 events | 4,033 ms (10,358) | 11 ms (245) | about 1,000,000 | 0 |
| Word in no event | 2,964 ms (3,051) | 10 ms (12) | 1,000,000 | 0 |
| Two letters, in no event | not measured | 2,877 ms (2,933) | not measured | 1,000,000 |

What was slow, and what fixed it:

| Problem | Cause | Fix |
|---|---|---|
| Rare words | PostgreSQL walks through the events by date and stops when a page is full. A rare word never fills the page, so it checked every event. | A trigram index on title, venue and city, which finds a word by its groups of three letters |
| Pages far down the list | Prisma's `cursor` option looks up the last event by its ID, then reads every event before it | Our own cursor holds the date and the ID, so the existing index can start right there |

PostgreSQL still walks by date for common words, because that is cheaper than collecting every match first. Category and date needed no index of their own.

The trigram index takes 90 MB for these events, and has to be updated whenever an event is created or edited.

**Known limit:** the index needs three letters in a row. A search with only one or two letters that match few events still checks everything. So can two common words that never appear together, such as two cities. The API therefore stops any search after 1 second and asks for a different one.

### Many people browsing at once

`npm run load:browse` on the same laptop. k6, the API, PostgreSQL and Redis shared its processor. The API was one process with 10 database connections. Every row is a single run after a warm-up.

Half of the requests open one of 20 popular events, 30% load the first page of the list and 20% search for one of 22 things. This mix is a guess, and so few different pages suit a cache well. Real visitors spread out more, so they would gain less. The seat map is not part of it. These visitors never stop to read, so each one stands for many real people.

**Before the cache**, with 1 million events and 20 seconds per row:

| Visitors at once | Requests per second | Failed | List, 95% within | Event page, 95% within | Search, 95% within | API processor use |
|---|---|---|---|---|---|---|
| 1 | 92 | 0 | 10 ms | 10 ms | 27 ms | 37% |
| 10 | 281 | 0 | 37 ms | 36 ms | 74 ms | 100% |
| 50 | 310 | 0 | 207 ms | 210 ms | 173 ms | 101% |
| 200 | 308 | 0 | 781 ms | 775 ms | 457 ms | 99% |

More visitors only waited longer. The API's own processor time ran out first (100% is one core), and not the database connections, as we had expected. So the fix had to be less work per request.

**With the cache**, with 100,000 events and 10 seconds per row:

| Redis | Visitors at once | Requests per second | Failed | List, 95% within | Event page, 95% within | Search, 95% within | Answers from Redis | API processor use |
|---|---|---|---|---|---|---|---|---|
| Off | 1 | 84 | 0 | 11 ms | 10 ms | 29 ms | 0% | 37% |
| Off | 50 | 544 | 0 | 125 ms | 142 ms | 163 ms | 0% | 103% |
| Off | 200 | 997 | 0 | 314 ms | 339 ms | 303 ms | 0% | 104% |
| On | 1 | 194 | 0 | 7 ms | 6 ms | 6 ms | 100% | 32% |
| On | 50 | 1,383 | 0 | 51 ms | 50 ms | 51 ms | 100% | 100% |
| On | 200 | 1,356 | 0 | 191 ms | 207 ms | 221 ms | 97% | 99% |
| Killed halfway | 50 | 953 | 0 | 104 ms | 120 ms | 137 ms | 74% | 99% |

- **Redis** answered 2.5 times as many requests with 50 visitors, and 1.4 times as many with 200.
- **"Off" is not the same as before the cache.** Requests that need the same page at the same moment already share one answer without Redis. That is probably why "off" gets faster with more visitors, which the first table does not show. The two tables also used different numbers of events, so compare rows within a table.
- **Killing Redis** in the middle of a run failed no requests. The rest were answered from PostgreSQL.
- **The limit is still the API's processor.** Going further takes more API processes.

### Naive booking compared with row locks

100 buyers asking for the same seat at once, with the API on a laptop and the database on Neon:

| Version | Buyers who got the seat | 95% answered within |
|---|---|---|
| Naive (git tag `naive-booking`) | 100 (should be 1) | 14.4 s |
| Row locks (current code) | 1 | 7.7 s |

The naive version checks that a seat is free and then books it, without locking it in between. Every buyer passes the check before the first booking is saved.

With row locks, the other 99 buyers were told the seat was taken, and no request failed. These are single runs. The times include the trip to Neon and back for every query, with at most 10 queries running at once, so compare them with each other and not with a local database.

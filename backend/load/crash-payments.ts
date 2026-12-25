import { mkdirSync, openSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { createFakePay } from "../fake-pay/app.js";
import { env } from "../src/config/env.js";
import { Buyer, createSale, type ProviderMessage } from "./crash-buyer.js";
import type { CrashPoint } from "./crash-points.js";
import { CrashingApi } from "./crashing-api.js";
import { checkInvariants, withLocalDatabase } from "./local-api.js";
import { describeResult, findOpenEnds, makePaymentChecksDue, passTime } from "./payment-ledger.js";

// Kills the API at every step of a payment, and checks that each payment still ends in tickets or
// a full refund. Then many buyers pay at once while it is killed at random moments.
//
//   npm run load:crash

const ROUNDS = 8;
const BUYERS_PER_ROUND = 10;
const SETTLE_LIMIT_MS = 60_000;
/** What the dead server had sent to the database last has arrived by then. */
const LAST_WORDS_MS = 200;
const LOG_PATH = "load/logs/crash-payments.log";

mkdirSync("load/logs", { recursive: true });
const baseUrl = `http://localhost:${env.PORT}`;
const api = new CrashingApi(baseUrl, openSync(LOG_PATH, "w"));
/** It runs in this process, so it remembers every payment while the API crashes. */
const fakePay = createFakePay({
  baseUrl: env.FAKE_PAY_URL,
  webhookUrl: `${baseUrl}/api/webhooks/fake-pay`,
  secret: env.FAKE_PAY_SECRET,
  retryDelaysMs: Array.from({ length: 100 }, () => 500),
});

/** Buys two seats, with a crash on the way. Returns what the buyer ended up with. */
type Story = (point: CrashPoint) => Promise<string>;

interface Chapter {
  title: string;
  story: Story;
  expected: string;
  /** Where the server dies, and what that means. */
  crashes: [point: CrashPoint, meaning: string][];
}

async function restartAfterCrash({ checkPayments }: { checkPayments: boolean }): Promise<void> {
  await sleep(LAST_WORDS_MS);
  await passTime();
  if (checkPayments) await makePaymentChecksDue();
  await api.start();
}

async function waitUntilSettled(): Promise<void> {
  const giveUpAt = Date.now() + SETTLE_LIMIT_MS;
  for (;;) {
    const openEnds = await findOpenEnds(fakePay.payments.values());
    if (openEnds.length === 0) return;
    if (Date.now() > giveUpAt) {
      throw new Error(`Not settled after a minute:\n${openEnds.join("\n")}`);
    }
    await sleep(100);
  }
}

// ─── Stories ─────────────────────────────────────────────────────────────────

async function holdTwoSeats(): Promise<Buyer> {
  const [buyer, sale] = await Promise.all([Buyer.create(baseUrl), createSale(1)]);
  await buyer.hold(sale.id, sale.pairs[0]);
  return buyer;
}

/** The buyer gets no answer, and asks again until the server is back. */
const startingToPay: Story = async (point) => {
  const buyer = await holdTwoSeats();
  await api.crashAt(point);
  await Promise.all([
    buyer.startPayment(),
    api.waitForCrash().then(() => restartAfterCrash({ checkPayments: false })),
  ]);
  await buyer.pay("once");
  await waitUntilSettled();
  return describeResult(buyer.bookingId);
};

/** The provider gets no answer to its message, and sends it again. */
const hearingFromProvider: Story = async (point) => {
  const buyer = await holdTwoSeats();
  await buyer.startPayment();
  await api.crashAt(point);
  await buyer.pay("once");
  await api.waitForCrash();
  await restartAfterCrash({ checkPayments: false });
  await waitUntilSettled();
  return describeResult(buyer.bookingId);
};

/** The provider's message never comes, so a job has to ask. */
const askingProvider: Story = async (point) => {
  const buyer = await holdTwoSeats();
  await buyer.startPayment();
  await buyer.pay("never");
  await api.crashAt(point);
  await makePaymentChecksDue();
  await api.waitForCrash();
  await restartAfterCrash({ checkPayments: true });
  await waitUntilSettled();
  return describeResult(buyer.bookingId);
};

/** The seats were given back before we heard of the payment. */
const refunding: Story = async (point) => {
  const buyer = await holdTwoSeats();
  await buyer.startPayment();
  await buyer.pay("never");
  await api.crashAt(point);
  await Promise.all([
    buyer.cancel(),
    api.waitForCrash().then(() => restartAfterCrash({ checkPayments: true })),
  ]);
  await waitUntilSettled();
  const emails = api.emails.filter((to) => to === buyer.email).length;
  if (emails === 0) throw new Error("The buyer was never told about the refund");
  return describeResult(buyer.bookingId);
};

const givingUp: Story = async (point) => {
  const buyer = await holdTwoSeats();
  await buyer.startPayment();
  await api.crashAt(point);
  await Promise.all([
    buyer.cancel(),
    api.waitForCrash().then(() => restartAfterCrash({ checkPayments: true })),
  ]);
  await waitUntilSettled();
  return describeResult(buyer.bookingId);
};

const buyingReturnedTicket: Story = async (point) => {
  const [seller, buyer, sale] = await Promise.all([
    Buyer.create(baseUrl),
    Buyer.create(baseUrl),
    createSale(1),
  ]);
  await seller.hold(sale.id, sale.pairs[0]);
  await seller.startPayment();
  await seller.pay("once");
  await waitUntilSettled();

  await buyer.joinWaitlist(sale.id);
  await seller.returnOneTicket();
  await buyer.acceptOffer(sale.id);
  await buyer.startPayment();
  await api.crashAt(point);
  await buyer.pay("once");
  await api.waitForCrash();
  await restartAfterCrash({ checkPayments: false });
  await waitUntilSettled();
  // The seller keeps one of their two tickets. That they were paid for the other is checked above.
  const [bought, kept] = await Promise.all([
    describeResult(buyer.bookingId),
    describeResult(seller.bookingId),
  ]);
  return `buyer ${bought}, seller ${kept}`;
};

const chapters: Chapter[] = [
  {
    title: "Starting to pay. The buyer asks again.",
    story: startingToPay,
    expected: "2 valid",
    crashes: [
      ["after paymentsRepository.create", "Payment written, not committed"],
      ["before paymentProvider.createCheckout", "Payment saved, provider not asked yet"],
      [
        "after paymentProvider.createCheckout",
        "Provider has a checkout page, we have not saved it",
      ],
      ["after idempotencyRepository.complete", "Checkout page written, not committed"],
      ["after paymentsService.start", "All saved, but the buyer got no answer"],
    ],
  },
  {
    title: "The buyer has paid. The provider sends its message again.",
    story: hearingFromProvider,
    expected: "2 valid",
    crashes: [
      ["after paymentsRepository.recordWebhookEvent", "Message noted, nothing done yet"],
      ["after paymentsRepository.markSucceeded", "Payment marked as paid, no tickets yet"],
      ["after bookingsRepository.confirm", "Seats sold, no tickets yet"],
      ["after ticketsRepository.createForBooking", "Tickets written, not committed"],
      ["after waitingRoomRepository.leaveAfterPaying", "Last step before the commit"],
      ["after paymentsService.handleWebhook", "All saved, but the provider got no answer"],
    ],
  },
  {
    title: "The message is lost. A job asks the provider.",
    story: askingProvider,
    expected: "2 valid",
    crashes: [
      ["after paymentProvider.getPayment", "We know it is paid, and saved nothing"],
      ["after ticketsRepository.createForBooking", "Tickets written, not committed"],
      ["after paymentsService.handlePaid", "All saved"],
    ],
  },
  {
    title: "Paid, but the seats were given back. A job refunds.",
    story: refunding,
    expected: "full refund",
    crashes: [
      ["after paymentProvider.closeCheckout", "We know it is paid, and saved nothing"],
      ["after paymentsRepository.createRefund", "Refund written, not committed"],
      ["after emailsRepository.enqueue", "Refund and email written, not committed"],
      ["before paymentProvider.refund", "Refund taken by the job, not sent"],
      ["after paymentProvider.refund", "Money sent back, and we have not saved that"],
      ["after paymentsRepository.markRefunded", "Refund finished, email not sent"],
      ["after emailService.send", "Email sent, and we have not saved that"],
    ],
  },
  {
    title: "Never paid, and the seats were given back. A job closes the checkout page.",
    story: givingUp,
    expected: "nothing paid",
    crashes: [
      ["before paymentProvider.closeCheckout", "Page still open"],
      ["after paymentProvider.closeCheckout", "Page closed, and we have not saved that"],
    ],
  },
  {
    title: "Buying a returned ticket. The buyer gets it, and the seller their money.",
    story: buyingReturnedTicket,
    expected: "buyer 1 valid, seller 1 valid",
    crashes: [
      ["after ticketsRepository.markReturned", "Seller's ticket ended, buyer has none"],
      ["after bookingsRepository.moveSeat", "Seat moved to the buyer"],
      ["after ticketsRepository.createForBooking", "Buyer's ticket written"],
      ["after paymentsRepository.createRefund", "Seller's refund written"],
      ["after emailsRepository.enqueue", "Last step before the commit"],
      ["after paymentsService.handleWebhook", "All saved, but the provider got no answer"],
      ["after paymentProvider.refund", "Seller's money sent, and we have not saved that"],
    ],
  },
];

/** Kills the server once at every step. */
async function crashAtEveryStep(): Promise<boolean> {
  let total = 0;
  let right = 0;
  for (const { title, story, expected, crashes } of chapters) {
    console.log(`\n${title}`);
    for (const [point, meaning] of crashes) {
      let result: string;
      try {
        result = await story(point);
      } catch (error) {
        console.log(`BROKEN  ${meaning} (${point})`);
        throw error;
      }
      const isRight = result === expected;
      total += 1;
      if (isRight) right += 1;
      console.log(`${isRight ? "OK    " : "BROKEN"}  ${meaning}: ${result}`);
    }
  }
  console.log(`\n${right} of ${total} crashes ended as they should`);
  return right === total;
}

// ─── Random crashes ──────────────────────────────────────────────────────────

interface Plan {
  webhook: ProviderMessage | null;
  cancels: boolean;
}

/** The buyers take turns. Null means that they do not pay. */
const PLANS: Plan[] = [
  { webhook: "once", cancels: false },
  { webhook: "never", cancels: false },
  { webhook: "repeated", cancels: false },
  { webhook: "once", cancels: true },
  { webhook: "never", cancels: true },
  { webhook: null, cancels: true },
];

async function buy(buyer: Buyer, eventId: string, seatIds: number[], plan: Plan): Promise<string> {
  await buyer.hold(eventId, seatIds);
  await buyer.startPayment();
  if (plan.webhook) await buyer.pay(plan.webhook);
  if (plan.cancels) await buyer.cancel();
  return buyer.bookingId;
}

/** Finds what nobody thought of, because the moments are random and many buyers are busy. */
async function crashAtRandom(): Promise<void> {
  const count = ROUNDS * BUYERS_PER_ROUND;
  const sale = await createSale(count);
  const buyers = await Promise.all(sale.pairs.map(() => Buyer.create(baseUrl)));
  const visits: Promise<PromiseSettledResult<string>[]>[] = [];

  for (let round = 0; round < ROUNDS; round += 1) {
    const first = round * BUYERS_PER_ROUND;
    visits.push(
      Promise.allSettled(
        buyers.slice(first, first + BUYERS_PER_ROUND).map((buyer, index) => {
          const place = first + index;
          return buy(buyer, sale.id, sale.pairs[place], PLANS[place % PLANS.length]);
        }),
      ),
    );
    const killAfterMs = Math.round(Math.random() * 800);
    await sleep(killAfterMs);
    await api.kill();
    console.log(`Killed the server ${killAfterMs} ms after ${BUYERS_PER_ROUND} buyers came`);
    await restartAfterCrash({ checkPayments: true });
  }

  const results = new Map<string, number>();
  const visited = (await Promise.all(visits)).flat();
  await makePaymentChecksDue();
  await waitUntilSettled();
  for (const visit of visited) {
    if (visit.status === "rejected") throw visit.reason;
    const result = await describeResult(visit.value);
    results.set(result, (results.get(result) ?? 0) + 1);
  }
  console.table([...results].map(([result, people]) => ({ result, buyers: people })));
}

await withLocalDatabase(async () => {
  const { hostname, port } = new URL(env.FAKE_PAY_URL);
  fakePay.app.listen(Number(port), hostname);
  try {
    await api.start();
    const isEveryStepSafe = await crashAtEveryStep();
    console.log(`\n${ROUNDS} crashes at random moments`);
    await crashAtRandom();
    console.log(`The server was killed ${api.crashes} times\n`);
    const isDataCorrect = await checkInvariants();
    const passed = isEveryStepSafe && isDataCorrect;
    console.log(passed ? "\nPASS" : "\nFAIL");
    return passed;
  } catch (error) {
    console.log(`\nFAIL. What the server printed is in backend/${LOG_PATH}`);
    throw error;
  } finally {
    await api.close();
  }
});

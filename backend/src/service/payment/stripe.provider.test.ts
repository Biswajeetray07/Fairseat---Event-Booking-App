import Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StripeProvider } from "./stripe.provider.js";

// Stripe's API is replaced by functions that record what they are asked. Checking webhook
// signatures needs no network, so that part is the real Stripe code.

const WEBHOOK_SECRET = "whsec_test_only";
const { webhooks } = new Stripe("sk_test_not_a_real_key");

const create = vi.fn();
const retrieve = vi.fn();
const expire = vi.fn();
const createRefund = vi.fn();
const listRefunds = vi.fn();
const provider = new StripeProvider(
  {
    checkout: { sessions: { create, retrieve, expire } },
    refunds: { create: createRefund, list: listRefunds },
    webhooks,
  } as unknown as Stripe,
  WEBHOOK_SECRET,
);

const paidSession = {
  id: "cs_test_1",
  client_reference_id: "payment-1",
  amount_total: 150_000,
  currency: "inr",
  payment_status: "paid",
  status: "complete",
  payment_intent: "pi_1",
};
const paidPayment = {
  paymentId: "payment-1",
  providerPaymentId: "cs_test_1",
  amount: 150_000,
  currency: "INR",
};

/** A webhook as Stripe would send it. */
function webhook(type: string, session: object, secret = WEBHOOK_SECRET) {
  const payload = JSON.stringify({ id: "evt_1", object: "event", type, data: { object: session } });
  const signature = webhooks.generateTestHeaderString({ payload, secret });
  return { body: Buffer.from(payload), headers: { "stripe-signature": signature } };
}

beforeEach(() => {
  vi.resetAllMocks();
  retrieve.mockResolvedValue(paidSession);
  listRefunds.mockResolvedValue({ data: [] });
});

describe("creating a checkout", () => {
  const request = {
    paymentId: "payment-1",
    amount: 150_000,
    currency: "INR",
    description: "Mumbai Nights",
    successUrl: "http://localhost:5173/bookings/1?checkout=done",
    cancelUrl: "http://localhost:5173/bookings/1",
    expiresAt: new Date("2027-01-01T10:45:00.900Z"),
  };

  it("asks for the exact amount, and returns Stripe's page", async () => {
    create.mockResolvedValue({ id: "cs_test_1", url: "https://checkout.stripe.com/c/1" });

    expect(await provider.createCheckout(request)).toEqual({
      providerPaymentId: "cs_test_1",
      checkoutUrl: "https://checkout.stripe.com/c/1",
    });
    const [session] = create.mock.calls[0];
    expect(session).toMatchObject({
      client_reference_id: "payment-1",
      line_items: [{ quantity: 1, price_data: { currency: "inr", unit_amount: 150_000 } }],
      adaptive_pricing: { enabled: false },
      success_url: "http://localhost:5173/bookings/1?checkout=done",
      cancel_url: "http://localhost:5173/bookings/1",
      expires_at: Date.parse("2027-01-01T10:45:00Z") / 1000,
    });
  });

  it("sends exactly the same request again when asked twice, so Stripe makes one", async () => {
    create.mockResolvedValue({ id: "cs_test_1", url: "https://checkout.stripe.com/c/1" });

    await provider.createCheckout(request);
    await provider.createCheckout(request);

    expect(create.mock.calls[1]).toEqual(create.mock.calls[0]);
    expect(create.mock.calls[0][1]).toEqual({ idempotencyKey: "checkout-payment-1" });
  });
});

describe("asking about a payment", () => {
  it.each([
    ["paid", "complete", "SUCCEEDED"],
    ["unpaid", "open", "PENDING"],
    ["unpaid", "complete", "PENDING"],
    ["unpaid", "expired", "EXPIRED"],
  ])("reads %s and %s as %s", async (payment_status, status, expected) => {
    retrieve.mockResolvedValue({ ...paidSession, payment_status, status });

    expect(await provider.getPayment("cs_test_1")).toEqual({ ...paidPayment, status: expected });
  });
});

describe("closing a checkout", () => {
  const openSession = { ...paidSession, payment_status: "unpaid", status: "open" };

  it("stops the page from taking money", async () => {
    expire.mockResolvedValue({ ...openSession, status: "expired" });

    expect((await provider.closeCheckout("cs_test_1")).status).toBe("EXPIRED");
    expect(expire).toHaveBeenCalledWith("cs_test_1");
  });

  it("reports the payment if the buyer paid just before", async () => {
    expire.mockRejectedValue(new Error("Only open sessions can be expired"));

    expect(await provider.closeCheckout("cs_test_1")).toEqual({
      ...paidPayment,
      status: "SUCCEEDED",
    });
  });

  it("fails if the page is still open, so that it is tried again", async () => {
    expire.mockRejectedValue(new Error("Stripe is down"));
    retrieve.mockResolvedValue(openSession);

    await expect(provider.closeCheckout("cs_test_1")).rejects.toThrow("Stripe is down");
  });
});

describe("refunding", () => {
  const request = { providerPaymentId: "cs_test_1", amount: 150_000, idempotencyKey: "refund-1" };

  it("refunds the payment behind the checkout, with our own key", async () => {
    createRefund.mockResolvedValue({ status: "succeeded" });

    expect(await provider.refund(request)).toBe("SUCCEEDED");
    expect(createRefund).toHaveBeenCalledWith(
      { payment_intent: "pi_1", amount: 150_000, metadata: { refundId: "refund-1" } },
      { idempotencyKey: "refund-refund-1-1" },
    );
  });

  it("is not done while Stripe says pending, and is only looked up from then on", async () => {
    createRefund.mockResolvedValue({ status: "pending" });
    expect(await provider.refund(request)).toBe("PENDING");

    const ours = { metadata: { refundId: "refund-1" } };
    listRefunds.mockResolvedValueOnce({ data: [{ ...ours, status: "pending" }] });
    expect(await provider.refund(request)).toBe("PENDING");
    listRefunds.mockResolvedValueOnce({ data: [{ ...ours, status: "succeeded" }] });
    expect(await provider.refund(request)).toBe("SUCCEEDED");

    expect(createRefund).toHaveBeenCalledOnce();
  });

  it("sends a new one, with a new key, after one that failed", async () => {
    listRefunds.mockResolvedValue({
      data: [{ metadata: { refundId: "refund-1" }, status: "failed" }],
    });
    createRefund.mockResolvedValue({ status: "succeeded" });

    expect(await provider.refund(request)).toBe("SUCCEEDED");
    expect(createRefund.mock.calls[0][1]).toEqual({ idempotencyKey: "refund-refund-1-2" });
  });

  it("counts as done if Stripe already refunded it, but not if anything else goes wrong", async () => {
    createRefund.mockRejectedValueOnce(
      Object.assign(new Error("Already refunded"), { code: "charge_already_refunded" }),
    );
    await expect(provider.refund(request)).resolves.toBe("SUCCEEDED");

    createRefund.mockRejectedValueOnce(new Error("Stripe is down"));
    await expect(provider.refund(request)).rejects.toThrow("Stripe is down");

    createRefund.mockResolvedValueOnce({ status: "failed" });
    await expect(provider.refund(request)).rejects.toThrow("could not refund");
  });
});

describe("Stripe's webhook", () => {
  it.each(["checkout.session.completed", "checkout.session.async_payment_succeeded"])(
    "reports a paid checkout: %s",
    (type) => {
      const { body, headers } = webhook(type, paidSession);

      expect(provider.readWebhook(body, headers)).toEqual({ ...paidPayment, eventId: "evt_1" });
    },
  );

  it("is ignored if it is not about a finished payment of ours", () => {
    const ignored = [
      webhook("payment_intent.created", { id: "pi_1" }),
      webhook("checkout.session.completed", { ...paidSession, payment_status: "unpaid" }),
      webhook("checkout.session.completed", { ...paidSession, client_reference_id: null }),
    ];

    for (const { body, headers } of ignored) expect(provider.readWebhook(body, headers)).toBeNull();
  });

  it("is refused if it was not signed by Stripe, or was changed afterwards", () => {
    const forged = webhook("checkout.session.completed", paidSession, "whsec_someone_else");
    const real = webhook("checkout.session.completed", paidSession);
    const changed = Buffer.from(real.body.toString().replace("payment-1", "payment-2"));

    expect(() => provider.readWebhook(forged.body, forged.headers)).toThrow("signature");
    expect(() => provider.readWebhook(changed, real.headers)).toThrow("signature");
    expect(() => provider.readWebhook(real.body, {})).toThrow("signature");
  });
});

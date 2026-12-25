import { escapeHtml } from "../src/lib/html.js";
import type { FakePayment } from "./app.js";

function page(content: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>FakePay test checkout</title>
    <style>
      body { font: 16px/1.5 system-ui, sans-serif; background: #f3f4f6; color: #111827; }
      main { max-width: 26rem; margin: 4rem auto; padding: 2rem; background: #fff; border-radius: 12px; }
      .amount { margin: 0; font-size: 2rem; font-weight: 700; }
      fieldset { margin: 1.5rem 0; border: 1px solid #d1d5db; border-radius: 8px; }
      label { display: block; }
      button { width: 100%; padding: 0.75rem; font: inherit; font-weight: 600; color: #fff; background: #1d4ed8; border: 0; border-radius: 8px; cursor: pointer; }
    </style>
  </head>
  <body>
    <main>
      <p>FakePay: a test payment page. No real money.</p>
      ${content}
    </main>
  </body>
</html>`;
}

export function messagePage(message: string): string {
  return page(`<h1>${escapeHtml(message)}</h1>`);
}

export function checkoutPage(payment: FakePayment): string {
  const amount = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: payment.currency,
  }).format(payment.amount / 100);

  return page(`
      <h1>${escapeHtml(payment.description)}</h1>
      <p class="amount">${escapeHtml(amount)}</p>
      <form method="post" action="/checkout/${encodeURIComponent(payment.providerPaymentId)}/pay">
        <fieldset>
          <legend>How FairSeat hears about it</legend>
          <label><input type="radio" name="webhook" value="once" checked /> Normally</label>
          <label><input type="radio" name="webhook" value="repeated" /> 5 times at once</label>
          <label><input type="radio" name="webhook" value="late" /> 15 seconds late</label>
          <label><input type="radio" name="webhook" value="never" /> Never</label>
        </fieldset>
        <button>Pay ${escapeHtml(amount)}</button>
      </form>
      <p><a href="${escapeHtml(payment.cancelUrl)}">Go back without paying</a></p>`);
}

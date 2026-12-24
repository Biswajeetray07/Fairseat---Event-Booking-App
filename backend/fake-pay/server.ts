import { env } from "../src/config/env.js";
import { createFakePay } from "./app.js";

if (env.NODE_ENV === "production") throw new Error("FakePay is only for development and tests");

const { app } = createFakePay({
  baseUrl: env.FAKE_PAY_URL,
  webhookUrl: `http://localhost:${env.PORT}/api/webhooks/fake-pay`,
  secret: env.FAKE_PAY_SECRET,
});

const { hostname, port } = new URL(env.FAKE_PAY_URL);
app.listen(Number(port), hostname, () => {
  console.log(`FakePay is ready at ${env.FAKE_PAY_URL}. No real money is involved.`);
});

import { checkInvariants, prepareBuyers, runAlongside, withLocalApi } from "./local-api.js";

// Runs the whole one-seat test on this computer:
//
//   npm run load:local               1,000 buyers
//   npm run load:local -- 200        200 buyers

const buyerCount = Number(process.argv[2] ?? 1000);

await withLocalApi(async () => {
  await prepareBuyers(buyerCount);
  const rush = await runAlongside("k6 run --quiet load/one-seat.js");
  const isDataCorrect = await checkInvariants();
  return rush === 0 && isDataCorrect;
});

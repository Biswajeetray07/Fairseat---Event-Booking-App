import "../src/app.js";
import { repeat } from "../src/lib/repeat.js";
import { sendDueEmails } from "../src/modules/emails/emails.jobs.js";
import { checkOpenPayments, sendDueRefunds } from "../src/modules/payments/payments.jobs.js";
import { returnOffersService } from "../src/modules/return-offers/return-offers.service.js";
import { emailService } from "../src/service/email/email.service.js";
import { stopAt, type CrashPoint } from "./crash-points.js";

// The normal API in a process of its own, which crashing-api.ts starts and kills.

/** The real jobs pause for 5 or 10 seconds, which would make this test very long. */
const JOB_PAUSE_MS = 500;

export type ServerCommand = { type: "START" } | { type: "CRASH_AT"; point: CrashPoint };

export type ServerMessage =
  | { type: "LOADED" }
  | { type: "STARTED" }
  /** The command arrived, so the next one to get to that point is stopped. */
  | { type: "ARMED" }
  | { type: "REACHED" }
  | { type: "EMAIL"; to: string };

function tell(message: ServerMessage): void {
  process.send?.(message);
}

// Nothing in this test may leave the computer, whatever the mail settings in .env say
emailService.send = (to) => {
  tell({ type: "EMAIL", to });
  return Promise.resolve();
};

async function start(): Promise<void> {
  await import("../src/server.js");
  // The same jobs as in src/jobs.ts, which are switched off here with RUN_JOBS=false
  repeat("crash test jobs", JOB_PAUSE_MS, async () => {
    await returnOffersService.handOut();
    await checkOpenPayments();
    await sendDueRefunds();
    await sendDueEmails();
  });
  tell({ type: "STARTED" });
}

process.on("message", (command: ServerCommand) => {
  if (command.type === "START") {
    void start();
    return;
  }
  stopAt(command.point, () => tell({ type: "REACHED" }));
  tell({ type: "ARMED" });
});
// The test itself has ended
process.on("disconnect", () => process.exit());

tell({ type: "LOADED" });

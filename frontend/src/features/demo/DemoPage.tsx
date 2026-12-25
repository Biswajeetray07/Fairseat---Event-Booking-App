import { ArmchairIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { Container } from "../../components/ui/Container";
import { FormMessage } from "../../components/ui/FormMessage";
import { Skeleton } from "../../components/ui/Skeleton";
import { StateMessage } from "../../components/ui/StateMessage";
import { useNow } from "../../hooks/useNow";
import { usePageTitle } from "../../hooks/usePageTitle";
import { ApiError } from "../../lib/api";
import { formatCountdown, formatNumber } from "../../lib/format";
import { readClearedRun, rememberClearedRun } from "./cleared-run";
import { useDemo, useStartDemo } from "./demo.hooks";
import type { DemoPhase, DemoRun } from "./demo.types";
import { DemoNumbers } from "./DemoNumbers";
import { DemoSeatMap } from "./DemoSeatMap";

const PHASES: Record<DemoPhase, string> = {
  PREPARING: "Getting the event ready.",
  JOINING: "Everyone is joining the waiting room at once.",
  SELLING: "Ticket sales are open. People are let in, pick seats and pay.",
  SOLD_OUT: "Every seat is sold. The rush is over.",
  STOPPED: "This run was stopped before every seat was sold.",
};

function phaseText(run: DemoRun): string {
  // The server that ran it went away and never said how it ended
  return run.isRunning || run.finishedAt ? PHASES[run.stats.phase] : PHASES.STOPPED;
}

function DemoContent() {
  const query = useDemo();
  const start = useStartDemo();
  const [clearedRun, setClearedRun] = useState(readClearedRun);
  const now = useNow();

  if (query.isPending) {
    return (
      <div role="status" aria-label="Loading the demo" className="flex flex-col gap-6">
        <Skeleton className="h-10 w-40" />
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    );
  }
  if (!query.data) {
    const isOff = query.error instanceof ApiError && query.error.status === 404;
    return (
      <StateMessage
        role="alert"
        icon={WarningCircleIcon}
        title={isOff ? "The demo is switched off here" : "The demo could not be loaded"}
        description={
          isOff ? "You can still look at the events and their seat maps." : query.error.message
        }
        action={
          isOff ? (
            <ButtonLink to="/events">Browse events</ButtonLink>
          ) : (
            <Button variant="secondary" onClick={() => void query.refetch()}>
              Try again
            </Button>
          )
        }
      />
    );
  }

  const demo = query.data;
  // The next run started later, so it shows up again by itself
  const run = demo.run?.startedAt === clearedRun ? null : demo.run;
  const serverNow = now + Date.parse(demo.serverTime) - query.dataUpdatedAt;
  const waitMs = demo.nextStartAt ? Date.parse(demo.nextStartAt) - serverNow : 0;
  const isRunning = run?.isRunning === true;

  function clear(startedAt: string): void {
    rememberClearedRun(startedAt);
    setClearedRun(startedAt);
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <Button
            disabled={isRunning || waitMs > 0 || start.isPending}
            onClick={() => start.mutate()}
          >
            {start.isPending
              ? "Starting"
              : isRunning
                ? "The rush is on"
                : waitMs > 0
                  ? `Next rush in ${formatCountdown(waitMs)}`
                  : "Start the rush"}
          </Button>
          {run && !isRunning && (
            <Button
              variant="secondary"
              disabled={start.isPending}
              onClick={() => clear(run.startedAt)}
            >
              Clear the result
            </Button>
          )}
          {run && (
            <p role="status" className="body-5 text-ink-secondary">
              {phaseText(run)}
            </p>
          )}
        </div>
        <p className="caption-2 text-ink-tertiary">
          All {formatNumber(demo.buyers)} buyers and {formatNumber(demo.bots)} bots are simulated
          inside our server, and no real money moves. The waiting room, the seat locks and the
          booking code are the same ones that real buyers use.
        </p>
        {start.isError && <FormMessage tone="error">{start.error.message}</FormMessage>}
      </div>

      {run ? (
        <div className="grid items-start gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            {run.eventId && <DemoSeatMap key={run.eventId} eventId={run.eventId} />}
          </div>
          <div className="lg:col-span-5">
            <DemoNumbers demo={demo} run={run} serverNow={serverNow} />
          </div>
        </div>
      ) : (
        <StateMessage
          icon={ArmchairIcon}
          title={`${formatNumber(demo.seats)} empty seats`}
          description="Start the rush and watch them fill up here."
        />
      )}
    </>
  );
}

/** Lets visitors see a sold out sale happen in about a minute, without an account. */
export function DemoPage() {
  usePageTitle("Start the rush");

  return (
    <Container className="flex flex-col gap-10 pt-16">
      <header className="flex max-w-3xl flex-col gap-4">
        <h1 className="heading-4 md:heading-3">Watch a sale sell out</h1>
        <p className="body-3 text-ink-secondary">
          A whole crowd wants the same 100 seats at the same moment, and some bots try to skip the
          line. Press the button and see who gets in, which seats go, and whether any seat is sold
          twice.
        </p>
      </header>
      <DemoContent />
    </Container>
  );
}

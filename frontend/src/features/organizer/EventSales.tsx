import { WarningCircleIcon } from "@phosphor-icons/react";
import { Button } from "../../components/ui/Button";
import { Skeleton } from "../../components/ui/Skeleton";
import { StateMessage } from "../../components/ui/StateMessage";
import { formatMoney, formatNumber } from "../../lib/format";
import { useEventStats } from "./organizer.hooks";

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-line bg-surface p-4">
      <dt className="caption-2 text-ink-secondary">{label}</dt>
      <dd className="heading-5 tabular-nums">{value}</dd>
      {note && <dd className="caption-5 text-ink-tertiary tabular-nums">{note}</dd>}
    </div>
  );
}

/** How a published event is selling. The numbers refresh by themselves. */
export function EventSales({ eventId }: { eventId: string }) {
  const stats = useEventStats(eventId, true);

  if (stats.isPending) {
    return (
      <div role="status" aria-label="Loading the sales numbers" className="flex flex-col gap-4">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    );
  }

  if (stats.isError) {
    return (
      <StateMessage
        role="alert"
        icon={WarningCircleIcon}
        title="The sales numbers could not be loaded"
        description={stats.error.message}
        action={
          <Button variant="secondary" onClick={() => void stats.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  const { data } = stats;
  return (
    <section aria-labelledby="sales-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="sales-title" className="heading-6">
          Sales
        </h2>
        <p className="caption-2 text-ink-tertiary">These numbers refresh every 10 seconds.</p>
      </div>

      <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Figure
          label="Sold"
          value={formatNumber(data.soldCount)}
          note={`of ${formatNumber(data.seatCount)} seats`}
        />
        <Figure label="Held right now" value={formatNumber(data.heldCount)} note="not paid yet" />
        <Figure label="Available" value={formatNumber(data.availableCount)} />
        <Figure
          label="Revenue"
          value={formatMoney(data.revenue, data.currency)}
          note="from paid bookings"
        />
      </dl>

      <ul className="flex flex-col gap-2">
        {data.tiers.map((tier) => (
          <li
            key={tier.tierId}
            className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="body-1">
                {tier.name}{" "}
                <span className="body-6 text-ink-secondary tabular-nums">
                  {formatMoney(tier.price, data.currency)}
                </span>
              </h3>
              <p className="body-4 tabular-nums">{formatMoney(tier.revenue, data.currency)}</p>
            </div>
            {/* Only a picture of the line below it, so screen readers skip it */}
            <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-surface-muted">
              <div
                className="h-full rounded-full bg-ink"
                style={{ width: `${(tier.soldCount / Math.max(tier.seatCount, 1)) * 100}%` }}
              />
            </div>
            <p className="caption-2 text-ink-secondary tabular-nums">
              {formatNumber(tier.soldCount)} of {formatNumber(tier.seatCount)} sold,{" "}
              {formatNumber(tier.heldCount)} held, {formatNumber(tier.availableCount)} available
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

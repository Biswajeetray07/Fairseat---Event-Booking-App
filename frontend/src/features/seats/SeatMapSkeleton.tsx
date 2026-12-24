import { Skeleton } from "../../components/ui/Skeleton";

/** Has the outline of the seat map, so the page does not jump when the seats arrive. */
export function SeatMapSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading the seat map"
      className="flex min-w-0 flex-col gap-6 rounded-2xl border border-line bg-surface p-4 md:p-6"
    >
      <Skeleton className="h-7 w-48" />
      <div className="grid gap-2 sm:grid-cols-3">
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-20 rounded-xl" />
      </div>
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}

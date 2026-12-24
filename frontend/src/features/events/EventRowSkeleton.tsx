import { Skeleton } from "../../components/ui/Skeleton";

/** Has the same shape as an EventRow, so the page does not jump when the events arrive. */
export function EventRowSkeleton() {
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-center sm:gap-6 sm:p-6">
      <Skeleton className="size-16 shrink-0 rounded-xl" />
      <div className="flex flex-1 flex-col gap-3">
        <Skeleton className="h-6 w-2/3 sm:w-64" />
        <Skeleton className="h-4 w-full sm:w-96" />
      </div>
      <div className="flex shrink-0 items-center gap-4 sm:flex-col sm:items-end sm:gap-2">
        <Skeleton className="h-6 w-20 rounded-full" />
        <Skeleton className="h-4 w-24" />
      </div>
    </div>
  );
}

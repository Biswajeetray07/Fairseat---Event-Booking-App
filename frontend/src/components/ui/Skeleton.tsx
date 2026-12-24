import { cn } from "../../lib/cn";

/** A grey block in the shape of content that is still loading. Give it a size. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-skeleton rounded-lg bg-surface-muted motion-reduce:animate-none",
        className,
      )}
    />
  );
}

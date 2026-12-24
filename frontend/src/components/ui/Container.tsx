import type { ReactNode } from "react";
import { cn } from "../../lib/cn";

/** Centres the content and keeps it away from the edges of the screen. */
export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-7xl px-4 md:px-8", className)}>{children}</div>;
}

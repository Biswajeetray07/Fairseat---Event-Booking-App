import { Link, type LinkProps } from "react-router";
import { cn } from "../../lib/cn";

/** A link inside a sentence or below a form. */
export function TextLink({ className, ...props }: LinkProps) {
  return (
    <Link
      className={cn(
        "rounded-sm font-medium text-accent underline-offset-4 hover:underline",
        className,
      )}
      {...props}
    />
  );
}

/** What an input, select and text area share. A red edge marks a field that is wrong. */
export const CONTROL =
  "body-3 w-full rounded-lg border border-line-control bg-surface px-3 py-2 text-ink transition-colors placeholder:text-ink-tertiary hover:border-ink-secondary aria-invalid:border-danger";

/** The ID that links a control to its error or hint, for screen readers. */
export function fieldMessageId(id: string, error?: string, hint?: string): string | undefined {
  return (error ?? hint) ? `${id}-message` : undefined;
}

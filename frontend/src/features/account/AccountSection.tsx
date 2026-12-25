import { useId, type ReactNode } from "react";

interface AccountSectionProps {
  title: string;
  description: string;
  /** So that other pages can link to this part of the page. */
  id?: string;
  children: ReactNode;
}

/** One card on the account page. */
export function AccountSection({ title, description, id, children }: AccountSectionProps) {
  const titleId = useId();

  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className="flex scroll-mt-24 flex-col gap-6 rounded-3xl border border-line bg-surface p-6"
    >
      <div className="flex flex-col gap-2">
        <h2 id={titleId} className="heading-6">
          {title}
        </h2>
        <p className="body-6 text-ink-secondary">{description}</p>
      </div>
      {children}
    </section>
  );
}

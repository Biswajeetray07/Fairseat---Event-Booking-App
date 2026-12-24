import type { ReactNode } from "react";
import { Container } from "../../components/ui/Container";
import { usePageTitle } from "../../hooks/usePageTitle";

interface LegalPageProps {
  title: string;
  summary: string;
  children: ReactNode;
}

/** The shared layout of the privacy and terms pages. */
export function LegalPage({ title, summary, children }: LegalPageProps) {
  usePageTitle(title);

  return (
    <Container className="pt-16">
      <article className="mx-auto flex max-w-[680px] flex-col gap-10">
        <header className="flex flex-col gap-4">
          <h1 className="heading-4 md:heading-3">{title}</h1>
          <p className="title-2 text-ink-secondary">{summary}</p>
        </header>
        {children}
      </article>
    </Container>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="heading-6">{title}</h2>
      <div className="body-3 flex flex-col gap-3 text-ink-secondary">{children}</div>
    </section>
  );
}

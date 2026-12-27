import type { ReactNode } from "react";
import { Container } from "../../components/ui/Container";
import { FigureFrame } from "../../components/ui/Figure";
import { Skeleton } from "../../components/ui/Skeleton";

interface AuthPageProps {
  title: string;
  description: ReactNode;
  children: ReactNode;
  /** Links to the other auth pages. */
  footer?: ReactNode;
}

/** The shared layout of the sign in, sign up and password pages: one narrow column. */
export function AuthPage({ title, description, children, footer }: AuthPageProps) {
  return (
    <Container className="pt-6">
      <div className="mx-auto flex max-w-md flex-col gap-8">
        <header className="flex flex-col gap-3">
          <FigureFrame name="padlock" />
          <h1 className="heading-4">{title}</h1>
          <p className="body-3 text-ink-secondary">{description}</p>
        </header>
        {children}
        {footer && <div className="body-6 flex flex-col gap-2 text-ink-secondary">{footer}</div>}
      </div>
    </Container>
  );
}

/** Shown while we find out whether the visitor is already signed in. */
export function AuthPageSkeleton() {
  return (
    <Container className="pt-6">
      <div role="status" aria-label="Loading" className="mx-auto flex max-w-md flex-col gap-8">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-6 w-full" />
        </div>
        <div className="flex flex-col gap-4">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
    </Container>
  );
}

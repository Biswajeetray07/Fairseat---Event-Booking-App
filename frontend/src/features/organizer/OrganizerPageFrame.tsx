import { ArrowLeftIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Container } from "../../components/ui/Container";
import { TextLink } from "../../components/ui/TextLink";

interface OrganizerPageFrameProps {
  /** Where the link at the top goes, and what it says. */
  backTo: string;
  backLabel: string;
  children: ReactNode;
}

/** The narrow column that the organizer's form and event pages share. */
export function OrganizerPageFrame({ backTo, backLabel, children }: OrganizerPageFrameProps) {
  return (
    <Container className="pt-16">
      <div className="mx-auto flex max-w-3xl flex-col gap-8">
        <TextLink to={backTo} className="body-5 flex items-center gap-1 self-start">
          <ArrowLeftIcon size={16} aria-hidden="true" />
          {backLabel}
        </TextLink>
        {children}
      </div>
    </Container>
  );
}

import { usePageTitle } from "../../hooks/usePageTitle";
import { Benefits } from "./sections/Benefits";
import { Faq } from "./sections/Faq";
import { FinalCta } from "./sections/FinalCta";
import { Hero } from "./sections/Hero";
import { HowItWorks } from "./sections/HowItWorks";
import { Proof } from "./sections/Proof";
import { Tagline } from "./sections/Tagline";

/** One goal for the whole page: get the visitor to the list of events. */
export function HomePage() {
  usePageTitle();

  return (
    <>
      <Hero />
      <Tagline />
      <Proof />
      <Benefits />
      <HowItWorks />
      <Faq />
      <FinalCta />
    </>
  );
}

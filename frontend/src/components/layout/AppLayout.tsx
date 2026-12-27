import { useRef } from "react";
import { Outlet, ScrollRestoration } from "react-router";
import { useFocusOnNavigation } from "../../hooks/useFocusOnNavigation";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

/**
 * What every page shares: the header, the footer, and a link for keyboard users that jumps
 * past the header. That link stays above the screen until it has focus.
 */
export function AppLayout() {
  const mainRef = useRef<HTMLElement>(null);
  useFocusOnNavigation(mainRef);

  return (
    <div className="flex min-h-svh flex-col">
      <a
        href="#main"
        className="button-sm fixed top-4 left-4 z-60 -translate-y-24 rounded-lg bg-action px-3 py-2 text-ink-inverted transition-transform duration-500 focus:translate-y-0"
      >
        Skip to content
      </a>
      <div
        aria-hidden="true"
        className="scroll-progress pointer-events-none fixed inset-x-0 top-0 z-60 h-0.5 bg-accent"
      />
      <SiteHeader />
      {/* The top padding keeps content clear of the floating header */}
      <main ref={mainRef} id="main" tabIndex={-1} className="flex-1 pt-24 outline-none">
        <Outlet />
      </main>
      <SiteFooter />
      {/* Starts every new page at the top, and scrolls to the section for links like /#faq */}
      <ScrollRestoration />
    </div>
  );
}

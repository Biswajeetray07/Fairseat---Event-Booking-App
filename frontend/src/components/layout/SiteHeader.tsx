import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router";
import { cn } from "../../lib/cn";
import { AccountControls } from "./AccountControls";
import { Logo } from "./Logo";
import { NAVIGATION, type NavigationLink } from "./navigation";

const DESKTOP_LINK =
  "title-4 rounded-lg px-3 py-2 text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink aria-[current=page]:bg-surface-muted aria-[current=page]:text-ink";

const MOBILE_LINK =
  "heading-5 animate-rise-in rounded-xl px-4 py-3 text-ink transition-colors hover:bg-surface-muted aria-[current=page]:bg-surface-muted motion-reduce:animate-fade-in";

/** The links of the open menu arrive one after another, this far apart. */
const LINK_DELAY_MS = 60;
const MAX_LINK_DELAY_MS = 400;

interface HeaderLinkProps {
  link: NavigationLink;
  className: string;
  delayMs?: number;
  onClick?: () => void;
}

function HeaderLink({ link, className, delayMs, onClick }: HeaderLinkProps) {
  const props = {
    to: link.to,
    className,
    style: delayMs === undefined ? undefined : { animationDelay: `${delayMs}ms` },
    onClick,
  };
  // NavLink marks itself as the current page. A plain Link never does.
  return link.isPage ? (
    <NavLink {...props}>{link.label}</NavLink>
  ) : (
    <Link {...props}>{link.label}</Link>
  );
}

/** Two lines that turn into a cross while the menu is open. */
function MenuToggle({ isOpen, onClick }: { isOpen: boolean; onClick: () => void }) {
  const line = "absolute h-0.5 w-4 rounded-full bg-ink transition-transform duration-500";
  return (
    <button
      type="button"
      aria-expanded={isOpen}
      aria-controls="mobile-menu"
      aria-label={isOpen ? "Close menu" : "Open menu"}
      onClick={onClick}
      className="relative flex size-10 items-center justify-center rounded-lg transition-colors hover:bg-surface-muted md:hidden"
    >
      <span className={cn(line, isOpen ? "rotate-45" : "-translate-y-1")} />
      <span className={cn(line, isOpen ? "-rotate-45" : "translate-y-1")} />
    </button>
  );
}

/** A small bar that floats above the page. On phones the links move into a full screen menu. */
export function SiteHeader() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const closeMenu = () => setIsMenuOpen(false);

  useEffect(() => {
    if (!isMenuOpen) return;

    const close = () => setIsMenuOpen(false);
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    // The menu only exists on small screens (below Tailwind's "md")
    const desktop = window.matchMedia("(min-width: 48rem)");

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    desktop.addEventListener("change", close);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", closeOnEscape);
      desktop.removeEventListener("change", close);
    };
  }, [isMenuOpen]);

  return (
    <header>
      <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4">
        <div className="pointer-events-auto flex items-center gap-8 rounded-2xl border border-line bg-surface/80 p-2 backdrop-blur-md md:gap-4">
          <Logo onClick={closeMenu} />
          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            {NAVIGATION.map((link) => (
              <HeaderLink key={link.to} link={link} className={DESKTOP_LINK} />
            ))}
          </nav>
          <div className="hidden md:block">
            <AccountControls layout="bar" />
          </div>
          <MenuToggle isOpen={isMenuOpen} onClick={() => setIsMenuOpen((isOpen) => !isOpen)} />
        </div>
      </div>

      {isMenuOpen && (
        <div
          id="mobile-menu"
          className="fixed inset-0 z-40 animate-fade-in overflow-y-auto bg-surface/95 backdrop-blur-xl md:hidden"
        >
          <nav aria-label="Main" className="flex flex-col gap-2 px-4 pt-24 pb-8">
            {NAVIGATION.map((link, index) => (
              <HeaderLink
                key={link.to}
                link={link}
                className={MOBILE_LINK}
                delayMs={Math.min(index * LINK_DELAY_MS, MAX_LINK_DELAY_MS)}
                onClick={closeMenu}
              />
            ))}
            <div
              className="animate-rise-in pt-6 motion-reduce:animate-fade-in"
              style={{
                animationDelay: `${Math.min(NAVIGATION.length * LINK_DELAY_MS, MAX_LINK_DELAY_MS)}ms`,
              }}
            >
              <AccountControls layout="menu" onNavigate={closeMenu} />
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}

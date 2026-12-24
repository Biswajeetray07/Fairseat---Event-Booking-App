export interface NavigationLink {
  to: string;
  label: string;
  /** A page of its own, so it is marked while the visitor is on it. The others are sections. */
  isPage: boolean;
}

const EVENTS: NavigationLink = { to: "/events", label: "Events", isPage: true };

/** Visitors get the links that explain FairSeat. */
const GUEST_NAVIGATION: NavigationLink[] = [
  EVENTS,
  { to: "/#how-it-works", label: "How it works", isPage: false },
  { to: "/#faq", label: "FAQ", isPage: false },
];

/** Signed-in users get the links to their own things in their place. */
const MEMBER_NAVIGATION: NavigationLink[] = [
  EVENTS,
  { to: "/bookings", label: "My bookings", isPage: true },
  { to: "/tickets", label: "My tickets", isPage: true },
];

/** Until we know whether someone is signed in, only the link that both lists share is shown. */
export function navigationFor(session: { user: object | null; isLoading: boolean }) {
  if (session.isLoading) return [EVENTS];
  return session.user ? MEMBER_NAVIGATION : GUEST_NAVIGATION;
}

/** How a link in the header bar looks. The page the visitor is on gets a grey background. */
export const DESKTOP_LINK =
  "title-4 rounded-lg px-3 py-2 text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink aria-[current=page]:bg-surface-muted aria-[current=page]:text-ink";

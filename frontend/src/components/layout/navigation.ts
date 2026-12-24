export interface NavigationLink {
  to: string;
  label: string;
  /** A page of its own, so it is marked while the visitor is on it. The others are sections. */
  isPage: boolean;
}

export const NAVIGATION: NavigationLink[] = [
  { to: "/events", label: "Events", isPage: true },
  { to: "/#how-it-works", label: "How it works", isPage: false },
  { to: "/#faq", label: "FAQ", isPage: false },
];

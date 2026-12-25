import { useEffect, useRef, type RefObject } from "react";
import { useLocation } from "react-router";

/**
 * Moves the keyboard focus to the content when another page opens. The browser only does this for
 * real page loads. Without it, a screen reader says nothing, and the next press of Tab starts
 * somewhere in the header.
 */
export function useFocusOnNavigation(contentRef: RefObject<HTMLElement | null>): void {
  const { pathname } = useLocation();
  const lastPathname = useRef(pathname);

  useEffect(() => {
    if (lastPathname.current === pathname) return;
    lastPathname.current = pathname;

    const content = contentRef.current;
    // The new page may have put the focus on one of its own fields
    if (!content || content.contains(document.activeElement)) return;
    content.focus({ preventScroll: true });
  }, [pathname, contentRef]);
}

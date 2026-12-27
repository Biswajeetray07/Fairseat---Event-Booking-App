import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion";
import { cn } from "../../lib/cn";

/** The line drawings we use, out of the ones the "hairline" package has. */
export type FigureName =
  | "basket"
  | "drawer"
  | "lockers"
  | "loupe"
  | "padlock"
  | "plot"
  | "plug"
  | "query"
  | "rail"
  | "slow"
  | "terrain"
  | "turntable"
  | "vault";

/** The background the drawing sits on. Its lines take their colours from it. */
type FigureTone = "light" | "subtle" | "tint" | "dark";

const TONES: Record<FigureTone, string> = {
  light: "figure-light",
  subtle: "figure-subtle",
  tint: "figure-tint",
  dark: "figure-dark",
};

interface FigureProps {
  name: FigureName;
  tone?: FigureTone;
  /** Shown until the drawing is there, and if it cannot be loaded. */
  fallback?: ReactNode;
  className?: string;
}

/**
 * Moves a pretend pointer across the drawing as the page scrolls, so the drawing answers the
 * scrolling: from its lower left when it comes into view to its upper right when it leaves.
 * A real pointer on the drawing takes over. Returns a function that stops it.
 */
function followScroll(host: HTMLElement): () => void {
  let frame = 0;
  let isPointerOver = false;

  // Our own pretend events are not "trusted", so they do not count as a real pointer
  const onEnter = (event: PointerEvent) => {
    if (event.isTrusted) isPointerOver = true;
  };
  const onLeave = (event: PointerEvent) => {
    if (event.isTrusted) isPointerOver = false;
  };

  function update(): void {
    frame = 0;
    if (isPointerOver) return;

    const box = host.getBoundingClientRect();
    const screen = window.innerHeight;
    if (box.bottom < 0 || box.top > screen) return;

    // 0 when the top of the drawing reaches the bottom of the screen, 1 when it has left at the top
    const progress = Math.min(1, Math.max(0, (screen - box.top) / (screen + box.height)));
    host.dispatchEvent(
      new PointerEvent("pointermove", {
        clientX: box.left + box.width * (0.2 + 0.6 * progress),
        clientY: box.top + box.height * (0.8 - 0.6 * progress),
        pointerType: "mouse",
      }),
    );
  }

  // At most one measurement per frame, however often the browser reports scrolling
  function schedule(): void {
    if (frame === 0) frame = requestAnimationFrame(update);
  }

  schedule();
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  host.addEventListener("pointerenter", onEnter);
  host.addEventListener("pointerleave", onLeave);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", schedule);
    host.removeEventListener("pointerenter", onEnter);
    host.removeEventListener("pointerleave", onLeave);
  };
}

/**
 * A line drawing that answers the pointer, and the scrolling of the page. Every drawing has the
 * same size, so they look alike wherever they are. It is decoration, so
 * screen readers skip it. The code for the drawings is only loaded when one comes near the
 * screen. Visitors who asked for less movement get a drawing that only answers their pointer.
 */
export function Figure({ name, tone = "light", fallback, className }: FigureProps) {
  const ref = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = usePrefersReducedMotion();
  const [isDrawn, setIsDrawn] = useState(false);

  useEffect(() => {
    const host = ref.current;
    if (!host) return;

    let isGone = false;
    let cleanUp = () => {};

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();

        void import("@lucasmarkes/hairline")
          .then((hairline) => {
            if (isGone) return;
            const figure = hairline[name](host, {
              intensity: 0.6,
              theme: tone === "dark" ? "dark" : "light",
            });
            const stopFollowing = prefersReducedMotion ? () => {} : followScroll(host);
            cleanUp = () => {
              stopFollowing();
              figure.destroy();
            };
            setIsDrawn(true);
          })
          // Without the drawing, the fallback simply stays
          .catch(() => {});
      },
      { rootMargin: "200px" },
    );
    observer.observe(host);

    return () => {
      isGone = true;
      observer.disconnect();
      cleanUp();
    };
  }, [name, tone, prefersReducedMotion]);

  return (
    <div className={cn("relative aspect-5/4 h-40 shrink-0", TONES[tone], className)}>
      <div ref={ref} aria-hidden="true" className="absolute inset-0" />
      {!isDrawn && fallback && (
        <div className="absolute inset-0 flex items-center justify-center">{fallback}</div>
      )}
    </div>
  );
}

/**
 * A drawing in a soft frame as wide as its place. Use it where a drawing sits above text, so
 * the frames line up with the text and with each other.
 */
export function FigureFrame({ name, fallback }: Pick<FigureProps, "name" | "fallback">) {
  return (
    <div className="flex items-center justify-center rounded-2xl bg-surface-subtle py-2">
      <Figure name={name} tone="subtle" fallback={fallback} />
    </div>
  );
}

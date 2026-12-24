import { useEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion";
import { cn } from "../../lib/cn";

/** The first word lights up when the text is this far down the screen, and the last one here. */
const START = 0.85;
const END = 0.35;

/**
 * Large text whose words go from faint to full colour, one at a time, as the visitor scrolls.
 * Each string is one line. Words that have lit up stay lit.
 */
export function TaglineReveal({ lines, className }: { lines: string[]; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const prefersReducedMotion = usePrefersReducedMotion();
  const [litWords, setLitWords] = useState(0);

  const wordsPerLine = lines.map((line) => line.split(" "));
  const wordCount = wordsPerLine.flat().length;
  /** How many words come before each line. */
  const lineStarts = wordsPerLine.map((_, index) => wordsPerLine.slice(0, index).flat().length);

  useEffect(() => {
    if (prefersReducedMotion) return;
    let frame = 0;

    function update(): void {
      frame = 0;
      const element = ref.current;
      if (!element) return;

      const start = window.innerHeight * START;
      const end = window.innerHeight * END;
      const progress = (start - element.getBoundingClientRect().top) / (start - end);
      const reached = Math.ceil(Math.min(1, Math.max(0, progress)) * wordCount);
      setLitWords((previous) => Math.max(previous, reached));
    }

    // At most one measurement per frame, however often the browser reports scrolling
    function schedule(): void {
      if (frame === 0) frame = requestAnimationFrame(update);
    }

    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [prefersReducedMotion, wordCount]);

  const lit = prefersReducedMotion ? wordCount : litWords;

  return (
    <p ref={ref} className={className}>
      {wordsPerLine.map((words, lineIndex) => (
        <span key={lineIndex} className="block text-balance">
          {words.map((word, wordIndex) => (
            <span
              key={wordIndex}
              className={cn(
                "transition-opacity duration-500",
                lineStarts[lineIndex] + wordIndex < lit ? "opacity-100" : "opacity-30",
              )}
            >
              {word}{" "}
            </span>
          ))}
        </span>
      ))}
    </p>
  );
}

"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

/*
 * Scroll reveals, after dimah-s3's `src/components/reveal.tsx`. A part reveals
 * once its top is 80px into the viewport, and only once.
 *
 * Parts are rendered visible. Nothing is hidden in the static HTML, so the page
 * reads with JavaScript off, before hydration, and if a script fails. Once
 * JavaScript runs, a part that is still below the fold gets
 * `data-reveal-state="hidden"` (styled in `global.css`) and is set to `shown`
 * as it scrolls in. A part already on screen is never hidden. Reduced motion
 * keeps a plain fade (see `global.css`).
 */
const MARGIN = 80;

let observer: IntersectionObserver | null = null;

function watch(): IntersectionObserver {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer?.unobserve(entry.target);
        (entry.target as HTMLElement).dataset.revealState = "shown";
      }
    },
    { rootMargin: `0px 0px -${MARGIN}px 0px` },
  );
  return observer;
}

function useReveal(stagger?: { delay: number; gap: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const delay = stagger?.delay;
  const gap = stagger?.gap;

  useEffect(() => {
    const el = ref.current;
    if (!el || el.dataset.revealState) return;
    // Already on screen when the page hydrates: leave it as it is.
    if (el.getBoundingClientRect().top < window.innerHeight - MARGIN) return;

    if (gap !== undefined) {
      el.querySelectorAll<HTMLElement>("[data-reveal-item]").forEach((item, index) => {
        item.style.setProperty("--reveal-delay", `${(delay ?? 0) + index * gap}s`);
      });
    }
    el.dataset.revealState = "hidden";
    const io = watch();
    io.observe(el);
    return () => io.unobserve(el);
  }, [delay, gap]);

  return ref;
}

/** A part that fades in and rises into place as it scrolls into view. */
export function Reveal({
  children,
  className,
  delay = 0,
  distance = 24,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  distance?: number;
}) {
  const ref = useReveal();
  const style = { "--reveal-y": `${distance}px`, "--reveal-delay": `${delay}s` } as CSSProperties;

  return (
    <div ref={ref} data-reveal className={className} style={style}>
      {children}
    </div>
  );
}

/** Reveals its `RevealItem`s one after another, `gap` seconds apart. */
export function RevealGroup({
  children,
  className,
  delay = 0,
  gap = 0.1,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  gap?: number;
}) {
  const ref = useReveal({ delay, gap });

  return (
    <div ref={ref} data-reveal-group className={className}>
      {children}
    </div>
  );
}

/** A part of a `RevealGroup`. `pop` springs a small mark up to size. */
export function RevealItem({
  children,
  className,
  pop = false,
}: {
  children: ReactNode;
  className?: string;
  pop?: boolean;
}) {
  return (
    <div data-reveal-item={pop ? "pop" : ""} className={className}>
      {children}
    </div>
  );
}

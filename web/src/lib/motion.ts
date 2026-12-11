import type { CSSProperties } from "react";
import { cn } from "cn";

/*
 * The site's motion, from dimah-s3's `src/lib/motion.ts`. Everything moves on
 * one curve, and nothing moves under reduced motion.
 *
 * - What is on screen when a page opens enters with CSS, so it plays before
 *   JavaScript loads: the landing hero with `enterHeadline`, docs pages with
 *   `enterPart`.
 * - Parts below the fold reveal with Motion as they scroll into view
 *   (`src/components/reveal.tsx`).
 */

/** A quick start that settles softly. `ease-smooth` in `global.css`. */
export const easeSmooth: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Fades in on mount, in CSS. Add a slide, a duration and a delay per part. */
export const enter =
  "motion-safe:animate-in motion-safe:fade-in motion-safe:fill-mode-backwards motion-safe:ease-smooth";

/** A part of a docs page: quick, so reading starts at once. */
export const enterPart = cn(
  enter,
  "motion-safe:animation-duration-500 motion-safe:slide-in-from-bottom-2",
);

/** A part of a landing hero: slower, rising out of a soft blur. */
export const enterHeadline = cn(
  enter,
  "motion-safe:animation-duration-800 motion-safe:blur-in-sm motion-safe:slide-in-from-bottom-3",
);

/** Starts a part's CSS entrance `ms` later, without delaying its hover. */
export function enterDelay(ms: number): CSSProperties {
  return { animationDelay: `${ms}ms` };
}

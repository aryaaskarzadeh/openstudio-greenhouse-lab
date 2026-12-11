import { useId } from "react";
import { cn } from "cn";

/**
 * The Greenhouse Lab mark: a glazed gable with a sprout under it and the sun
 * outside, on a green tile. Drawn on a 32-unit grid so it stays crisp from a
 * 16 px favicon to the hero. The same drawing is `app/icon.svg`.
 */
export function Logo({ className, title }: { className?: string; title?: string }) {
  const id = useId().replace(/:/g, "");
  const tile = `${id}-tile`;
  const glass = `${id}-glass`;

  return (
    <svg
      viewBox="0 0 32 32"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={cn("size-6 shrink-0", className)}
    >
      <defs>
        <linearGradient id={tile} x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#36b37e" />
          <stop offset="1" stopColor="#0f5c3d" />
        </linearGradient>
        <linearGradient id={glass} x1="16" y1="8" x2="16" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.32" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.06" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill={`url(#${tile})`} />
      <circle cx="24.6" cy="7.4" r="2.3" fill="#ffd27a" />
      <path d="M6.5 15 16 8l9.5 7v9.5h-19Z" fill={`url(#${glass})`} />
      <path
        d="M6.5 15 16 8l9.5 7v9.5h-19ZM6.5 15h19"
        fill="none"
        stroke="#fff"
        strokeWidth="1.9"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path
        d="M16 24.5v-6.2M16 21.2Q11.4 20.9 11 16.6Q15.6 16.9 16 21.2ZM16 19.2Q20.6 18.9 21 14.6Q16.4 14.9 16 19.2Z"
        fill="#fff"
        stroke="#fff"
        strokeWidth="1.2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

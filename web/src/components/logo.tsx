import { cn } from "cn";

type LogoSize = "sm" | "md" | "lg";

/**
 * The Greenhouse Lab mark: a flat architect's section of an attached sunspace
 * (a glazed lean-to against a wall, with the sun and a seedling) on a green
 * tile. Drawn on a 32-unit grid and flat-coloured, no gradients.
 *
 * It sheds detail as it shrinks, so it stays legible:
 * - `lg` (32 px and up): the full drawing, with the sun's ray and the leaf.
 * - `md` (20-31 px, the default, used in the nav): heavier strokes and a
 *   larger sun; no ray, no leaf.
 * - `sm` (19 px and below): heavier still. This is also `app/icon.svg`.
 *
 * `apple-icon.png` and the Open Graph image use the full drawing.
 */
export function Logo({
  className,
  title,
  size = "md",
}: {
  className?: string;
  title?: string;
  size?: LogoSize;
}) {
  const full = size === "lg";
  const stroke = full ? 2.2 : size === "md" ? 2.8 : 3.2;
  const sun = full ? 2.6 : size === "md" ? 3 : 3.4;

  return (
    <svg
      viewBox="0 0 32 32"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={cn("size-6 shrink-0", className)}
    >
      <rect width="32" height="32" rx="8" fill="#13694a" />
      <circle cx="24.5" cy="8" r={sun} fill="#ffc857" />
      <path
        d="M8 25V8.5M8 11.5l16.5 6.5V25M5.5 25h21"
        fill="none"
        stroke="#fff"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {full && (
        <>
          <path d="M21.5 10.5 17 17" stroke="#ffc857" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="1.6 1.8" />
          <path d="M15.5 24.5c-3-.6-3.6-3.4-2.8-5.6 2.5.4 3.4 2.8 2.8 5.6Z" fill="#9be3bf" />
        </>
      )}
    </svg>
  );
}

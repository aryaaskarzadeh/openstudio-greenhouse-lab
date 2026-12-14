import { ImageZoom } from "fumadocs-ui/components/image-zoom";
import { ChevronRight } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { cn } from "cn";
import { CursorOverlay, type CursorStep } from "@/components/docs/cursor-overlay";

/**
 * A tutorial screenshot: rounded, bordered, click to zoom, optional caption.
 *
 * Props
 * - `src`      image path (for example `/docs/studio-01.png`) or a static import
 * - `alt`      required description for screen readers
 * - `caption`  optional text shown under the image (also in the zoomed view)
 * - `width`, `height`  intrinsic size, default 1600 x 1000; set them to avoid layout shift
 * - `priority` load eagerly (first image on a page)
 * - `bleed`    let the image sit edge to edge without the inner frame (for screenshots that already have a window border)
 * - `cursor`   an animated mouse that clicks or drags through the steps, in image pixels:
 *              `cursor={[{ x: 22, y: 605, label: "Open Measures" }, { x: 1264, y: 806, drag: { x: 230, y: 326 }, item: "Performance Report" }]}`
 *
 * Usage in MDX: `<Figure src="/docs/x.png" alt="..." caption="..." />`
 */
export function Figure({
  src,
  alt,
  caption,
  width = 1600,
  height = 1000,
  priority,
  bleed,
  cursor,
}: {
  src: string;
  alt: string;
  caption?: ReactNode;
  width?: number;
  height?: number;
  priority?: boolean;
  bleed?: boolean;
  cursor?: CursorStep[];
}) {
  return (
    <figure className="not-prose my-8">
      <div
        className={cn(
          "overflow-hidden rounded-xl border border-fd-border bg-fd-card shadow-[0_1px_2px_rgb(0_0_0/0.06),0_8px_24px_-8px_rgb(0_0_0/0.18)] dark:shadow-[0_1px_2px_rgb(0_0_0/0.5),0_8px_28px_-8px_rgb(0_0_0/0.7)] dark:ring-1 dark:ring-white/5",
          !bleed && "p-1.5",
        )}
      >
        <div className="relative">
          <ImageZoom
            src={src}
            alt={alt}
            width={width}
            height={height}
            priority={priority}
            caption={caption}
            className={cn("h-auto w-full", bleed ? "" : "rounded-lg")}
            sizes="(min-width: 1024px) 800px, 100vw"
          />
          {cursor?.length ? <CursorOverlay steps={cursor} width={width} height={height} /> : null}
        </div>
      </div>
      {caption ? <figcaption className="mt-2.5 px-2 text-center text-sm text-pretty text-fd-muted-foreground">{caption}</figcaption> : null}
    </figure>
  );
}

/**
 * A keyboard key: `<Kbd>Ctrl</Kbd> + <Kbd>S</Kbd>`. Always left to right.
 */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd
      dir="ltr"
      className="inline-block rounded-md border border-fd-border border-b-2 bg-fd-muted px-1.5 py-px align-baseline font-mono text-[0.8em] leading-5 whitespace-nowrap text-fd-foreground"
    >
      {children}
    </kbd>
  );
}

/**
 * A path through a user interface. Give the steps as `path` split on `>` or
 * `→`: `<UiPath path="Measures > Reporting Measures" />`, or pass children
 * as an array of steps. Steps stay in reading order; the chevron mirrors in RTL.
 */
export function UiPath({ path, children }: { path?: string; children?: ReactNode }) {
  const steps = path ? path.split(/\s*(?:>|→|›)\s*/).filter(Boolean) : null;
  const items: ReactNode[] = steps ?? (Array.isArray(children) ? children : [children]);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1 align-baseline">
      {items.map((step, i) => (
        <Fragment key={i}>
          {i > 0 ? <ChevronRight aria-hidden className="size-3 text-fd-muted-foreground rtl:-scale-x-100" /> : null}
          <span className="rounded-md bg-fd-muted px-1.5 py-px text-[0.9em] font-medium text-fd-foreground">{step}</span>
        </Fragment>
      ))}
    </span>
  );
}
